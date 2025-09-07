require("./system/config.js");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  makeInMemoryStore,
  jidDecode
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const { Boom } = require("@hapi/boom");
const chalk = require("chalk");
const readline = require("readline");
const { smsg } = require("./system/lib/myfunction");

const store = makeInMemoryStore({ logger: pino().child({ level: "silent", stream: "store" }) });
const usePairingCode = true;

const question = (text) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(text, (ans) => {
    rl.close();
    resolve(ans);
  }));
};

async function StartZenn() {
  const { state, saveCreds } = await useMultiFileAuthState("./session");
  const sock = makeWASocket({
    logger: pino({ level: "silent" }),
    printQRInTerminal: !usePairingCode,
    auth: state,
    browser: ["Ubuntu", "Chrome", "20.0.04"]
  });

  if (usePairingCode && !state.creds.registered) {
    console.log(chalk.cyan('-[ 🔗 Time To Pairing! ]'));
    const nomor = await question(chalk.green('-📞 MASUKKAN NOMOR YANG INGIN DIJADIKAN BOT:'));
    if (!/^\d{8,15}$/.test(nomor.trim())) {
      console.log(chalk.red('❌ NOMOR TIDAK VALID! MASUKKAN HANYA ANGKA TANPA SPASI ATAU TANDA +'));
      process.exit();
    }
    try {
      const code = await sock.requestPairingCode(nomor.trim(), '11111111');
      console.log(chalk.green('\n✅ PAIRING CODE:\n') + chalk.magenta.bold(code));
      console.log('📱 Buka WhatsApp > Perangkat Tertaut > Masukkan kode di atas');
    } catch (err) {
      console.error(chalk.red('❌ Gagal generate pairing code:'), err.message);
    }
  }

  sock.ev.on("connection.update", async ({ connection, lastDisconnect }) => {
    if (connection === "close") {
      const code = new Boom(lastDisconnect?.error)?.output?.statusCode;
      const reasons = {
        [DisconnectReason.badSession]: "Bad Session, hapus session dan scan ulang!",
        [DisconnectReason.connectionClosed]: "Koneksi tertutup, mencoba menghubungkan ulang...",
        [DisconnectReason.connectionLost]: "Koneksi terputus dari server, menghubungkan ulang...",
        [DisconnectReason.connectionReplaced]: "Session digantikan, tutup session lama!",
        [DisconnectReason.loggedOut]: "Perangkat keluar, silakan scan ulang!",
        [DisconnectReason.restartRequired]: "Restart diperlukan, memulai ulang...",
        [DisconnectReason.timedOut]: "Koneksi timeout, menghubungkan ulang..."
      };
      console.log(chalk.red(reasons[code] || `Disconnect: ${code}`));
      if (code === DisconnectReason.connectionReplaced || code === DisconnectReason.badSession) {
        process.exit();
      } else {
        return StartZenn();
      }
    }

    if (connection === "open") {
      console.log(chalk.green.bold("\n-[ WhatsApp Terhubung! ]"));
      await sock.sendMessage("6285607618334@s.whatsapp.net", { text: "BOT BERHASIL TERHUBUNG!" });
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    try {
      const msg = messages[0];
      if (type !== "notify" || !msg?.message || msg.key.remoteJid === "status@broadcast") return;
      const m = smsg(sock, msg, store);
      require("./system/whatsapp")(sock, m, msg, store);
    } catch (err) {
      console.log("Error di messages.upsert:", err);
    }
  });

  sock.decodeJid = (jid) => {
    if (!jid) return jid;
    if (/:\d+@/gi.test(jid)) {
      const decoded = jidDecode(jid) || {};
      return (decoded.user && decoded.server) ? `${decoded.user}@${decoded.server}` : jid;
    }
    return jid;
  };

  sock.sendText = (jid, text, quoted = "", options = {}) =>
    sock.sendMessage(jid, { text, ...options }, { quoted });

  sock.ev.on("contacts.update", (updates) => {
    for (let contact of updates) {
      const id = sock.decodeJid(contact.id);
      if (store && store.contacts) store.contacts[id] = { id, name: contact.notify };
    }
  });

  sock.ev.on("creds.update", saveCreds);
  return sock;
}

console.log(chalk.green.bold("Bot WhatsApp VannHost - Starting..."));
StartZenn();