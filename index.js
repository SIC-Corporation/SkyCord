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
client.PREFIX = "sd.";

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
    const auth = req.headers.authorization;

    if (auth !== `Bearer ${process.env.BOOTLOADER_KEY}`) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const { command, enabled } = req.body;

    if (command === "maintenance") {
      maintenance = enabled;

      await client.user.setPresence({
        status: enabled ? "idle" : "online",
        activities: [{
          name: enabled ? "🚧 Maintenance" : "Skycord",
          type: 0
        }]
      });

      return res.json({ ok: true });
    }

    if (command === "stopservices") {
      servicesStopped = enabled;

      await client.user.setPresence({
        status: enabled ? "dnd" : "online",
        activities: [{
          name: enabled ? "⛔ Disabled" : "Skycord",
          type: 0
        }]
      });

      return res.json({ ok: true });
    }

    if (command === "startservices") {
      maintenance = false;
      servicesStopped = false;

      await client.user.setPresence({
        status: "online",
        activities: [{
          name: "Skycord",
          type: 0
        }]
      });

      return res.json({ ok: true });
    }

    return res.status(400).json({ error: "Unknown command" });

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

  if (maintenance && message.author.id !== process.env.OWNER_ID) {
    return message.reply("🚧 Skycord is under maintenance.");
  }

  if (servicesStopped && message.author.id !== process.env.OWNER_ID) {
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
