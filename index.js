require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  Collection,
  EmbedBuilder
} = require("discord.js");

const fs = require("fs");
const express = require("express");

const app = express();
app.use(express.json());

/*
==========================
DISCORD CLIENT
==========================
*/

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.DirectMessages,
  ],
});

/*
==========================
STATE
==========================
*/

client.commands = new Collection();
client.activeCalls = new Map();
client.PREFIX = process.env.PREFIX || "sd.";
client.OWNER_ID = process.env.OWNER_ID || "1101862076839886971";

/*
==========================
CONTROL STATE (BOOTLOADER)
==========================
*/

let maintenance = false;
let servicesStopped = false;

/*
==========================
CONTROL ROUTE (BOOTLOADER → SKYCORD)
==========================
*/

const controlRoute = express.Router();

controlRoute.post("/", async (req, res) => {
  try {
    // Fail closed: if BOOTLOADER_KEY is missing, nothing is authorized.
    const key = process.env.BOOTLOADER_KEY;
    const auth = req.headers.authorization;

    if (!key || auth !== `Bearer ${key}`) {
      return res.status(401).json({ ok: false, success: false, error: "Unauthorized" });
    }

    const { command, enabled } = req.body || {};
    const on = Boolean(enabled);

    if (command === "maintenance" || command === "globalMaintenance" || command === "localMaintenance") {
      maintenance = on;

      await client.user.setPresence({
        status: on ? "idle" : "online",
        activities: [{
          name: on ? "🚧 Maintenance" : "Skycord",
          type: 0
        }]
      });

      return res.json({ ok: true, success: true, command });
    }

    if (command === "stopservices" || command === "stopServices") {
      servicesStopped = on;

      await client.user.setPresence({
        status: on ? "dnd" : "online",
        activities: [{
          name: on ? "⛔ Disabled" : "Skycord",
          type: 0
        }]
      });

      return res.json({ ok: true, success: true, command });
    }

    if (command === "startservices" || command === "startServices") {
      maintenance = false;
      servicesStopped = false;

      await client.user.setPresence({
        status: "online",
        activities: [{
          name: "Skycord",
          type: 0
        }]
      });

      return res.json({ ok: true, success: true, command });
    }

    if (command === "setprefix") {
      const value = req.body?.value;
      if (typeof value !== "string" || value.length < 1 || value.length > 5) {
        return res.status(400).json({ ok: false, success: false, error: "Invalid prefix" });
      }
      client.PREFIX = value;
      return res.json({ ok: true, success: true, command, prefix: value });
    }

    if (command === "status") {
      return res.json({
        ok: true,
        success: true,
        command,
        state: { maintenance, servicesStopped, prefix: client.PREFIX }
      });
    }

    return res.status(400).json({ ok: false, success: false, error: "Unknown command" });

  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Server error" });
  }
});

app.use("/control", controlRoute);

/*
==========================
COMMAND LOADER
==========================
*/

const commandFiles = fs
  .readdirSync("./commands")
  .filter(f => f.endsWith(".js"));

for (const file of commandFiles) {
  const cmd = require(`./commands/${file}`);
  client.commands.set(cmd.name, cmd);

  if (cmd.extra) {
    for (const extra of cmd.extra) {
      client.commands.set(extra.name, extra);
    }
  }
}

/*
==========================
READY
==========================
*/

client.once("ready", () => {
  console.log(`✅ Skycord online as ${client.user.tag}`);

  client.user.setPresence({
    status: "online",
    activities: [{
      name: "sd.help | SkyCord",
      type: 3 // WATCHING
    }]
  });
});

/*
==========================
MESSAGE HANDLER
==========================
*/

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;

  if (maintenance && message.author.id !== client.OWNER_ID) {
    return message.reply("🚧 Skycord is under maintenance.");
  }

  if (servicesStopped && message.author.id !== client.OWNER_ID) {
    return;
  }

  if (!message.content.startsWith(client.PREFIX)) return;

  const args = message.content
    .slice(client.PREFIX.length)
    .trim()
    .split(/ +/);

  const commandName = args.shift()?.toLowerCase();
  const command = client.commands.get(commandName);

  if (!command) return;

  try {
    await command.execute(message, args, client);
  } catch (err) {
    console.error(err);
    message.reply("❌ Something went wrong running that command.");
  }
});

/*
==========================
VOICE SYSTEM
==========================
*/

client.on("voiceStateUpdate", async (oldState, newState) => {
  const member = newState.member;
  if (!member || member.user.bot) return;

  const joined = !oldState.channelId && newState.channelId;
  const left = oldState.channelId && !newState.channelId;

  for (const [callId, call] of client.activeCalls) {

    if (joined && newState.channelId === call.channelId) {
      call.members.add(member.id);

      const textChannel = newState.guild.channels.cache.find(
        c => c.name === "skycord-calls" && c.isTextBased()
      );

      if (textChannel) {
        textChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor("#00b4d8")
              .setDescription(`📞 **${member.displayName}** joined the call!`)
              .setTimestamp()
          ]
        });
      }
    }

    if (left && oldState.channelId === call.channelId) {
      call.members.delete(member.id);

      const textChannel = oldState.guild.channels.cache.find(
        c => c.name === "skycord-calls" && c.isTextBased()
      );

      if (textChannel) {
        textChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor("#e63946")
              .setDescription(`📴 **${member.displayName}** left the call.`)
              .setTimestamp()
          ]
        });
      }

      if (call.members.size === 0) {
        client.activeCalls.delete(callId);

        const vc = oldState.guild.channels.cache.get(call.channelId);
        if (vc) vc.delete().catch(() => {});

        if (textChannel) {
          textChannel.send(`📵 Call \`${callId}\` ended — everyone left.`);
        }
      }
    }
  }
});

/*
==========================
HTTP SERVER (RENDER REQUIRED)
==========================
*/

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("Control server running on " + PORT);
});

/*
==========================
LOGIN
==========================
*/

client.login(process.env.DISCORD_TOKEN);

/*
==========================
HEARTBEAT (MOBBY BOOTLOADER)
==========================
*/

const BOOTLOADER_URL = (process.env.BOOTLOADER_URL || "").replace(/\/+$/, "");

if (BOOTLOADER_URL) {
  const reportHeartbeat = async () => {
    if (!client.isReady()) return;

    try {
      await fetch(`${BOOTLOADER_URL}/heartbeat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.BOOTLOADER_KEY || ""}`,
        },
        body: JSON.stringify({
          id: "skycord",
          name: "SkyCord",
          status: servicesStopped ? "dnd" : maintenance ? "maintenance" : "online",
          maintenance,
          servicesStopped,
          prefix: client.PREFIX,
          ping: client.ws.ping,
          uptime: Math.floor(process.uptime()),
          guilds: client.guilds.cache.size,
        }),
      });
    } catch (err) {
      console.error("[heartbeat]", err.message);
    }
  };

  client.once("ready", () => reportHeartbeat());
  setInterval(reportHeartbeat, 30000);
}
