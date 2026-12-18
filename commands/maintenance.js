const { EmbedBuilder } = require('discord.js');

function parseDuration(str) {
  const match = str.match(/^(\d+)(s|m|h)$/);
  if (!match) return null;
  const value = parseInt(match[1]);
  const unit = match[2];
  const ms = unit === 's' ? value * 1000 : unit === 'm' ? value * 60000 : value * 3600000;
  const label = unit === 's' ? `${value} second(s)` : unit === 'm' ? `${value} minute(s)` : `${value} hour(s)`;
  return { ms, label };
}

function replyEmbed(color, title, description) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: 'SkyCord — Skype on Discord' });
}

function lockedReply() {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor('#e63946')
        .setDescription('❌ Maintenance was turned on by the Bootloader. Use the Bootloader to turn it off.')
        .setFooter({ text: 'SkyCord — Skype on Discord' }),
    ],
  };
}

const mtCmd = {
  name: 'mt',
  async execute(message, args, client) {
    if (message.author.id !== client.OWNER_ID)
      return message.reply({ embeds: [replyEmbed('#e63946', '❌ Not Allowed', 'Only the bot owner can use this!')] });

    const toggle = args[0]?.toLowerCase();
    if (!['on', 'off'].includes(toggle))
      return message.reply({ embeds: [replyEmbed('#f4a261', 'ℹ️ Usage', `❌ Usage: \`${client.PREFIX}mt on\` or \`${client.PREFIX}mt off\``)] });

    if (toggle === 'on') {
      if (client.maintenance.locked) return message.reply(lockedReply());
      client.maintenance.active = true;
      client.maintenance.timed = false;
      client.maintenance.endsAt = null;
      client.maintenance.duration = null;
      client.maintenance.locked = false;
      if (client.maintenance.timer) { clearTimeout(client.maintenance.timer); client.maintenance.timer = null; }
      await client.syncPresence?.();

      return message.reply({
        embeds: [replyEmbed('#f4a261', '🔧 Maintenance Mode ON', 'SkyCord is now in maintenance mode. Only the owner can use `mt off`.')],
      });
    } else {
      if (client.maintenance.locked) return message.reply(lockedReply());
      client.maintenance.active = false;
      client.maintenance.timed = false;
      client.maintenance.endsAt = null;
      client.maintenance.duration = null;
      client.maintenance.locked = false;
      if (client.maintenance.timer) { clearTimeout(client.maintenance.timer); client.maintenance.timer = null; }
      await client.syncPresence?.();

      return message.reply({
        embeds: [replyEmbed('#06d6a0', '✅ Maintenance Mode OFF', 'SkyCord is back online! All commands are available.')],
      });
    }
  }
};

const tmCmd = {
  name: 'tm',
  async execute(message, args, client) {
    if (message.author.id !== client.OWNER_ID)
      return message.reply({ embeds: [replyEmbed('#e63946', '❌ Not Allowed', 'Only the bot owner can use this!')] });

    if (args[0]?.toLowerCase() === 'off') {
      if (client.maintenance.locked) return message.reply(lockedReply());
      client.maintenance.active = false;
      client.maintenance.timed = false;
      client.maintenance.endsAt = null;
      client.maintenance.duration = null;
      client.maintenance.locked = false;
      if (client.maintenance.timer) { clearTimeout(client.maintenance.timer); client.maintenance.timer = null; }
      await client.syncPresence?.();

      return message.reply({
        embeds: [replyEmbed('#06d6a0', '✅ Timed Maintenance Cancelled', 'Maintenance has been lifted early. SkyCord is back online!')],
      });
    }

    const durationStr = args[0];
    const toggle = args[1]?.toLowerCase();

    if (!durationStr || toggle !== 'on') {
      return message.reply({ embeds: [replyEmbed('#f4a261', 'ℹ️ Usage', `❌ Usage: \`${client.PREFIX}tm 5m on\` or \`${client.PREFIX}tm off\``)] });
    }

    const parsed = parseDuration(durationStr);
    if (!parsed) {
      return message.reply({ embeds: [replyEmbed('#f4a261', '❌ Invalid Duration', 'Use `5s`, `5m`, or `2h`')] });
    }

    if (client.maintenance.locked) return message.reply(lockedReply());

    client.maintenance.active = true;
    client.maintenance.timed = true;
    client.maintenance.endsAt = Date.now() + parsed.ms;
    client.maintenance.duration = parsed.label;
    client.maintenance.locked = false;

    if (client.maintenance.timer) clearTimeout(client.maintenance.timer);
    client.maintenance.timer = setTimeout(() => {
      client.maintenance.active = false;
      client.maintenance.timed = false;
      client.maintenance.endsAt = null;
      client.maintenance.duration = null;
      client.maintenance.locked = false;
      console.log(`⏱️ Timed maintenance ended after ${parsed.label}`);
      client.syncPresence?.();
    }, parsed.ms);
    await client.syncPresence?.();

    const endUnix = Math.floor(client.maintenance.endsAt / 1000);
    const embed = new EmbedBuilder()
      .setColor('#f4a261')
      .setTitle('⏱️ Timed Maintenance ON')
      .setDescription(`Maintenance mode activated for **${parsed.label}**.\nSkyCord will automatically come back online after that.`)
      .addFields(
        { name: 'Ends In', value: parsed.label, inline: true },
        { name: 'Ends At', value: `<t:${endUnix}:f> (<t:${endUnix}:R>)`, inline: true }
      )
      .setFooter({ text: 'SkyCord — Skype on Discord' });

    message.reply({ embeds: [embed] });
  }
};

module.exports = mtCmd;
module.exports.extra = [tmCmd];
