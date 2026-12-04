const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');

const ROOT_DIR = __dirname;
const PORT = Number(process.env.PORT || 3001);

const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.json': 'application/json; charset=UTF-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function loadEnv(envPath) {
  const vars = {};
  if (!fs.existsSync(envPath)) return vars;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if (
      val.length >= 2 &&
      ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
    ) {
      val = val.slice(1, -1);
    }
    if (key) vars[key] = val;
  }
  return vars;
}

function getCfg(fileEnv, key, fallback = '') {
  return (fileEnv[key] && fileEnv[key].trim()) || (process.env[key] && process.env[key].trim()) || fallback;
}

function cleanHeader(str) {
  return String(str || '').replace(/[\r\n]+/g, ' ').trim();
}

function encodeHeader(str) {
  const cleaned = cleanHeader(str);
  return cleaned ? `=?UTF-8?B?${Buffer.from(cleaned, 'utf8').toString('base64')}?=` : '';
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function normalizeIndianPhone(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function createLineReader(socket) {
  let buffer = '';
  const queue = [];
  let waiting = null;
  let closedErr = null;

  const flush = () => {
    while (waiting && queue.length) {
      const { resolve } = waiting;
      waiting = null;
      resolve(queue.shift());
    }
  };

  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      queue.push(line);
    }
    flush();
  });

  socket.on('error', (err) => {
    closedErr = err;
    if (waiting) {
      const { reject } = waiting;
      waiting = null;
      reject(err);
    }
  });

  socket.on('close', () => {
    if (!closedErr) closedErr = new Error('SMTP connection closed unexpectedly.');
    if (waiting) {
      const { reject } = waiting;
      waiting = null;
      reject(closedErr);
    }
  });

  return {
    async readResponse() {
      const lines = [];
      while (true) {
        let line;
        if (queue.length) {
          line = queue.shift();
        } else {
          if (closedErr) throw closedErr;
          line = await new Promise((resolve, reject) => {
            waiting = { resolve, reject };
          });
        }
        lines.push(line);
        if (line.length >= 4 && line[3] === ' ') {
          return { code: Number(line.slice(0, 3)), text: lines.join('\n') };
        }
      }
    }
  };
}

async function sendSmtpMail(cfg, mail) {
  const port = Number(cfg.port);
  const secure = String(cfg.secure || 'tls').toLowerCase();

  let socket = secure === 'ssl'
    ? tls.connect({ host: cfg.host, port, servername: cfg.host })
    : net.connect({ host: cfg.host, port });

  socket.setTimeout(20000, () => {
    socket.destroy(new Error('SMTP connection timed out.'));
  });

  await new Promise((resolve, reject) => {
    socket.once(secure === 'ssl' ? 'secureConnect' : 'connect', resolve);
    socket.once('error', reject);
  });

  let reader = createLineReader(socket);

  const expect = async (codes, step) => {
    const res = await reader.readResponse();
    if (!codes.includes(res.code)) {
      throw new Error(`SMTP failure at ${step} (${res.code}): ${res.text}`);
    }
    return res;
  };

  const cmd = async (line, codes, step) => {
    socket.write(`${line}\r\n`);
    return expect(codes, step);
  };

  try {
    await expect([220], 'banner');
    await cmd('EHLO localhost', [250], 'EHLO');

    if (secure === 'tls') {
      await cmd('STARTTLS', [220], 'STARTTLS');
      socket.removeAllListeners('data');
      socket.removeAllListeners('error');
      socket.removeAllListeners('close');

      socket = await new Promise((resolve, reject) => {
        const tlsSock = tls.connect(
          { socket, servername: cfg.host },
          () => resolve(tlsSock)
        );
        tlsSock.once('error', reject);
      });
      reader = createLineReader(socket);
      await cmd('EHLO localhost', [250], 'EHLO after STARTTLS');
    }

    await cmd('AUTH LOGIN', [334], 'AUTH LOGIN');
    await cmd(Buffer.from(cfg.user, 'utf8').toString('base64'), [334], 'AUTH user');
    await cmd(Buffer.from(cfg.pass, 'utf8').toString('base64'), [235], 'AUTH pass');

    await cmd(`MAIL FROM:<${cfg.fromEmail}>`, [250], 'MAIL FROM');
    await cmd(`RCPT TO:<${cfg.toEmail}>`, [250, 251], 'RCPT TO');
    await cmd('DATA', [354], 'DATA');

    const boundary = `=_PT_${crypto.randomBytes(12).toString('hex')}`;
    const fromHeader = cfg.fromName
      ? `${encodeHeader(cfg.fromName)} <${cfg.fromEmail}>`
      : `<${cfg.fromEmail}>`;
    const replyToHeader = `${encodeHeader(mail.replyToName)} <${mail.replyToEmail}>`;

    const headers = [
      `Date: ${new Date().toUTCString()}`,
      `From: ${fromHeader}`,
      `To: <${cfg.toEmail}>`,
      `Reply-To: ${replyToHeader}`,
      `Subject: ${encodeHeader(mail.subject)}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`
    ];

    const chunk64 = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trim();

    const body =
      `--${boundary}\r\n` +
      `Content-Type: text/plain; charset=UTF-8\r\n` +
      `Content-Transfer-Encoding: base64\r\n\r\n` +
      `${chunk64(mail.textBody)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: text/html; charset=UTF-8\r\n` +
      `Content-Transfer-Encoding: base64\r\n\r\n` +
      `${chunk64(mail.htmlBody)}\r\n` +
      `--${boundary}--\r\n`;

    const rawMsg = (`${headers.join('\r\n')}\r\n\r\n${body}`)
      .replace(/\r?\n/g, '\r\n')
      .replace(/^\./gm, '..');

    socket.write(`${rawMsg}\r\n.\r\n`);
    await expect([250], 'DATA end');
    await cmd('QUIT', [221], 'QUIT');
  } finally {
    socket.destroy();
  }
}

function logServerError(msg) {
  console.error('[SMTP Error]', msg);
  try {
    const logDir = path.join(ROOT_DIR, 'logs');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, 'enquiry-errors.log'), `[${new Date().toISOString()}] ${msg}\n`);
  } catch {
    /* ignore write errors */
  }
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin && origin !== 'null' ? origin : '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=UTF-8' });
  res.end(JSON.stringify(obj));
}

async function handleEnquiry(req, res) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64 * 1024) {
      return sendJson(res, 413, { ok: false, error: 'Payload too large.' });
    }
  }

  let payload = {};
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    return sendJson(res, 400, { ok: false, error: 'Invalid JSON request.' });
  }

  const name = String(payload.name || '').trim();
  const phoneNorm = normalizeIndianPhone(payload.phone || '');
  const email = cleanHeader(payload.email || '');
  const config = String(payload.config || 'Pristine Towers').trim() || 'Pristine Towers';
  const visitDate = String(payload.visitDate || '').trim();
  const message = String(payload.message || '').trim();
  const source = String(payload.source || 'Website Enquiry Form').trim();

  if (name.length < 2) {
    return sendJson(res, 400, { ok: false, error: 'Please enter your full name.' });
  }
  if (!/^[6-9]\d{9}$/.test(phoneNorm)) {
    return sendJson(res, 400, { ok: false, error: 'Please enter a valid 10-digit Indian mobile number.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return sendJson(res, 400, { ok: false, error: 'Please enter a valid email address.' });
  }

  const fileEnv = loadEnv(path.join(ROOT_DIR, '.env'));
  const smtpCfg = {
    host: getCfg(fileEnv, 'SMTP_HOST', 'smtp.gmail.com'),
    port: getCfg(fileEnv, 'SMTP_PORT', '587'),
    secure: getCfg(fileEnv, 'SMTP_SECURE', 'tls'),
    user: getCfg(fileEnv, 'SMTP_USER'),
    pass: getCfg(fileEnv, 'SMTP_PASS'),
    fromName: getCfg(fileEnv, 'SMTP_FROM_NAME', 'Pristine tower'),
    fromEmail: getCfg(fileEnv, 'SMTP_FROM_EMAIL'),
    toEmail: getCfg(fileEnv, 'MAIL_TO_EMAIL')
  };

  if (!smtpCfg.user || !smtpCfg.pass || !smtpCfg.fromEmail || !smtpCfg.toEmail) {
    return sendJson(res, 500, { ok: false, error: 'SMTP configuration missing in .env.' });
  }

  const submittedAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  const textLines = [
    'New Lead Enquiry - Pristine Towers (Global City, Virar West)',
    '----------------------------------------------------------',
    `Full Name: ${name}`,
    `Mobile Number: +91 ${phoneNorm}`,
    `Email Address: ${email}`,
    `Interested In: ${config}`
  ];
  if (visitDate) textLines.push(`Preferred Visit Date: ${visitDate}`);
  if (message) textLines.push(`Message: ${message}`);
  textLines.push(`Source: ${source}`, `Submitted At: ${submittedAt}`);

  let optionalRows = '';
  if (visitDate) {
    optionalRows += `<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;width:36%;">Preferred Visit Date</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">${escapeHtml(visitDate)}</td></tr>`;
  }
  if (message) {
    optionalRows += `<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;vertical-align:top;">Message</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">${escapeHtml(message).replace(/\n/g, '<br>')}</td></tr>`;
  }

  const htmlBody = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f3f0e9;font-family:Arial,Helvetica,sans-serif;">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #dfd7c7;border-radius:10px;overflow:hidden;">
<div style="background:#1D0407;padding:20px 24px;border-bottom:3px solid #C6A46C;">
<p style="margin:0 0 4px;font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#C6A46C;">Pristine Towers &bull; Global City, Virar West</p>
<h2 style="margin:0;font-size:20px;color:#ffffff;">New Website Enquiry Received</h2>
</div>
<table style="width:100%;border-collapse:collapse;font-size:14px;">
<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;width:36%;">Full Name</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">${escapeHtml(name)}</td></tr>
<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;">Mobile Number</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;"><a href="tel:+91${escapeHtml(phoneNorm)}" style="color:#1E6B47;font-weight:600;text-decoration:none;">+91 ${escapeHtml(phoneNorm)}</a></td></tr>
<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;">Email Address</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;"><a href="mailto:${escapeHtml(email)}" style="color:#1E6B47;text-decoration:none;">${escapeHtml(email)}</a></td></tr>
<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;">Configuration</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">${escapeHtml(config)}</td></tr>
${optionalRows}
<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;">Form Source</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">${escapeHtml(source)}</td></tr>
<tr><td style="padding:10px 14px;font-weight:600;color:#202D29;">Submitted At</td><td style="padding:10px 14px;color:#555;">${escapeHtml(submittedAt)}</td></tr>
</table></div></body></html>`;

  try {
    await sendSmtpMail(smtpCfg, {
      subject: `New Pristine Towers Enquiry - ${name} (${config})`,
      replyToName: name,
      replyToEmail: email,
      textBody: textLines.join('\r\n'),
      htmlBody
    });
    console.log(`[SMTP] Sent enquiry from ${name} (${phoneNorm}, ${source}) -> ${smtpCfg.toEmail}`);
    return sendJson(res, 200, { ok: true, message: 'Thank you! Your enquiry has been sent to our sales team.' });
  } catch (err) {
    logServerError(`${source} | ${err.message}`);
    return sendJson(res, 500, {
      ok: false,
      error: 'Unable to send enquiry right now. Please try again or contact us on +91 97303 69917.'
    });
  }
}

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath.replace(/^\/+/, ''));
  const safePath = path.normalize(path.join(ROOT_DIR, rel));
  if (!safePath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  const relNorm = path.normalize(rel);
  if (
    base.startsWith('.env') ||
    base === '.htaccess' ||
    base === '.gitignore' ||
    base.startsWith('.git') ||
    base === 'server.js' ||
    relNorm.startsWith(`logs${path.sep}`) ||
    base === 'logs'
  ) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const ext = path.extname(safePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(safePath).pipe(res);
}

const server = http.createServer((req, res) => {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  const urlPath = (req.url || '/').split('?')[0];
  if (req.method === 'POST' && (urlPath === '/send-enquiry.php' || urlPath === '/api/enquiry')) {
    return handleEnquiry(req, res);
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(req, res, urlPath);
  }
  sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Pristine Towers local server + SMTP mailer running at http://127.0.0.1:${PORT}/`);
});
