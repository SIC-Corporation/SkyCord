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

let servicesStopped = false;

client.maintenance = {
  active: false,
  timed: false,
  endsAt: null,
  duration: null,
  timer: null,
  locked: false,
};

client.isMaintenanceActive = () => {
  const mt = client.maintenance;
  if (!mt.active) return false;
  if (mt.timed && mt.endsAt && Date.now() >= mt.endsAt) {
    mt.active = false;
    mt.timed = false;
    mt.endsAt = null;
    mt.duration = null;
    mt.locked = false;
    return false;
  }
  return true;
};

client.syncPresence = async () => {
  if (!client.user) return;
  const mt = client.isMaintenanceActive();
  const stopped = !!servicesStopped;
  await client.user.setPresence({
    status: stopped ? "dnd" : mt ? "idle" : "online",
    activities: [{
      name: stopped ? "⛔ Disabled" : mt ? "🚧 Maintenance" : "Skycord",
      type: 0
    }]
  });
};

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
      const mt = client.maintenance;
      if (mt.timer) {
        clearTimeout(mt.timer);
        mt.timer = null;
      }
      mt.active = on;
      mt.timed = false;
      mt.endsAt = null;
      mt.duration = null;
      mt.locked = on;

      await client.syncPresence();

      return res.json({ ok: true, success: true, command });
    }

    if (command === "stopservices" || command === "stopServices") {
      servicesStopped = on;

      await client.syncPresence();

      return res.json({ ok: true, success: true, command });
    }

    if (command === "startservices" || command === "startServices") {
      const mt = client.maintenance;
      if (mt.timer) {
        clearTimeout(mt.timer);
        mt.timer = null;
      }
      mt.active = false;
      mt.timed = false;
      mt.endsAt = null;
      mt.duration = null;
      mt.locked = false;
      servicesStopped = false;

      await client.syncPresence();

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
        state: {
          maintenance: client.isMaintenanceActive(),
          localMaintenance: client.isMaintenanceActive(),
          globalMaintenance: false,
          maintenanceLocked: !!client.maintenance.locked,
          maintenanceTimed: !!client.maintenance.timed,
          maintenanceEndsAt: client.maintenance.endsAt,
          maintenanceDuration: client.maintenance.duration,
          servicesStopped,
          prefix: client.PREFIX
        }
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

  if (servicesStopped && message.author.id !== client.OWNER_ID) {
    return;
  }

  const prefixed = message.content.startsWith(client.PREFIX);
  const args = prefixed ? message.content.slice(client.PREFIX.length).trim().split(/ +/) : [];
  const commandName = prefixed ? args.shift()?.toLowerCase() : '';

  // Maintenance check — only owner "mt off" is seen; all other commands are blocked
  if (client.isMaintenanceActive()) {
    const mt = client.maintenance;
    const isOwner = message.author.id === client.OWNER_ID;
    const isMtOff = prefixed && commandName === 'mt' && args[0]?.toLowerCase() === 'off';

    if (!(isOwner && isMtOff)) {
      if (!prefixed) return;
      const endLine = mt.timed && mt.endsAt
        ? `\n⏱️ Maintenance ends <t:${Math.floor(mt.endsAt / 1000)}:f> (<t:${Math.floor(mt.endsAt / 1000)}:R>)`
        : '';
      return message.reply(`Message not Delivered - Maintenance Mode On${endLine}`);
    }
  }

  if (!prefixed) return;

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

const PORT = process.env.PORT || 8080;

app.get("/", (req, res) => {
  res.json({ status: "SkyCord online" });
});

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
          status: servicesStopped ? "dnd" : client.isMaintenanceActive() ? "maintenance" : "online",
          maintenance: client.isMaintenanceActive(),
          maintenanceEndsAt: client.maintenance.endsAt,
          maintenanceLocked: !!client.maintenance.locked,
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
