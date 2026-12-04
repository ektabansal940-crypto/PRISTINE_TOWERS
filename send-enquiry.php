<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=UTF-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'Method not allowed.']);
    exit;
}

/**
 * Load key=value pairs from .env without failing if missing.
 */
function loadEnvFile(string $path): array
{
    $vars = [];
    if (!is_file($path) || !is_readable($path)) {
        return $vars;
    }
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return $vars;
    }
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || $trimmed[0] === '#') {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        $val = trim(substr($trimmed, $pos + 1));
        if (strlen($val) >= 2 && (($val[0] === '"' && substr($val, -1) === '"') || ($val[0] === "'" && substr($val, -1) === "'"))) {
            $val = substr($val, 1, -1);
        }
        if ($key !== '') {
            $vars[$key] = $val;
        }
    }
    return $vars;
}

function getConfig(array $fileEnv, string $key, string $default = ''): string
{
    if (isset($fileEnv[$key]) && $fileEnv[$key] !== '') {
        return $fileEnv[$key];
    }
    $envVal = getenv($key);
    if ($envVal !== false && $envVal !== '') {
        return (string) $envVal;
    }
    if (isset($_ENV[$key]) && $_ENV[$key] !== '') {
        return (string) $_ENV[$key];
    }
    return $default;
}

function cleanHeaderValue(string $value): string
{
    return trim(str_replace(["\r", "\n"], ' ', $value));
}

function encodeHeaderDisplay(string $name): string
{
    $clean = cleanHeaderValue($name);
    if ($clean === '') {
        return '';
    }
    return '=?UTF-8?B?' . base64_encode($clean) . '?=';
}

function normalizeIndianPhone(string $raw): string
{
    $digits = preg_replace('/\D+/', '', $raw) ?? '';
    if (strlen($digits) === 12 && strpos($digits, '91') === 0) {
        return substr($digits, 2);
    }
    if (strlen($digits) === 11 && strpos($digits, '0') === 0) {
        return substr($digits, 1);
    }
    return $digits;
}

function smtpReadResponse($socket): array
{
    $lines = [];
    $code = 0;
    while (!feof($socket)) {
        $line = fgets($socket, 2048);
        if ($line === false) {
            break;
        }
        $lines[] = rtrim($line, "\r\n");
        if (strlen($line) >= 4 && $line[3] === ' ') {
            $code = (int) substr($line, 0, 3);
            break;
        }
    }
    return [$code, implode("\n", $lines)];
}

function smtpExpect($socket, array $expectedCodes, string $step): string
{
    [$code, $text] = smtpReadResponse($socket);
    if (!in_array($code, $expectedCodes, true)) {
        throw new RuntimeException("SMTP failure at {$step} (code {$code}): {$text}");
    }
    return $text;
}

function smtpCommand($socket, string $command, array $expectedCodes, string $step): string
{
    fwrite($socket, $command . "\r\n");
    return smtpExpect($socket, $expectedCodes, $step);
}

function sendViaSmtp(array $cfg, array $mail): void
{
    $host = $cfg['host'];
    $port = (int) $cfg['port'];
    $secure = strtolower($cfg['secure']);
    $remote = ($secure === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;

    $context = stream_context_create([
        'ssl' => [
            'verify_peer' => true,
            'verify_peer_name' => true,
            'allow_self_signed' => false,
        ],
    ]);

    $errno = 0;
    $errstr = '';
    $socket = @stream_socket_client($remote, $errno, $errstr, 20, STREAM_CLIENT_CONNECT, $context);
    if (!$socket) {
        throw new RuntimeException("Could not connect to SMTP server ({$errno}): {$errstr}");
    }
    stream_set_timeout($socket, 20);

    try {
        smtpExpect($socket, [220], 'banner');

        $ehloHost = preg_replace('/[^A-Za-z0-9.\-]/', '', $_SERVER['SERVER_NAME'] ?? 'localhost') ?: 'localhost';
        smtpCommand($socket, "EHLO {$ehloHost}", [250], 'EHLO');

        if ($secure === 'tls') {
            smtpCommand($socket, 'STARTTLS', [220], 'STARTTLS');
            $cryptoMethod = STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT;
            if (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT')) {
                $cryptoMethod |= STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT;
            }
            if (!@stream_socket_enable_crypto($socket, true, $cryptoMethod)) {
                throw new RuntimeException('Failed to establish TLS encryption with SMTP server.');
            }
            smtpCommand($socket, "EHLO {$ehloHost}", [250], 'EHLO after STARTTLS');
        }

        smtpCommand($socket, 'AUTH LOGIN', [334], 'AUTH LOGIN');
        smtpCommand($socket, base64_encode($cfg['user']), [334], 'AUTH user');
        smtpCommand($socket, base64_encode($cfg['pass']), [235], 'AUTH password');

        smtpCommand($socket, 'MAIL FROM:<' . $cfg['fromEmail'] . '>', [250], 'MAIL FROM');
        smtpCommand($socket, 'RCPT TO:<' . $cfg['toEmail'] . '>', [250, 251], 'RCPT TO');
        smtpCommand($socket, 'DATA', [354], 'DATA');

        $boundary = '=_PT_' . bin2hex(random_bytes(12));
        $fromHeader = $cfg['fromName'] !== ''
            ? encodeHeaderDisplay($cfg['fromName']) . ' <' . $cfg['fromEmail'] . '>'
            : '<' . $cfg['fromEmail'] . '>';
        $replyToHeader = encodeHeaderDisplay($mail['replyToName']) . ' <' . $mail['replyToEmail'] . '>';

        $headers = [
            'Date: ' . date('r'),
            'From: ' . $fromHeader,
            'To: <' . $cfg['toEmail'] . '>',
            'Reply-To: ' . $replyToHeader,
            'Subject: ' . encodeHeaderDisplay($mail['subject']),
            'MIME-Version: 1.0',
            'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
        ];

        $body = "--{$boundary}\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($mail['textBody'])) . "\r\n"
            . "--{$boundary}\r\n"
            . "Content-Type: text/html; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($mail['htmlBody'])) . "\r\n"
            . "--{$boundary}--\r\n";

        $rawMessage = implode("\r\n", $headers) . "\r\n\r\n" . $body;
        // RFC 5321 dot-stuffing
        $rawMessage = preg_replace('/^\./m', '..', str_replace(["\r\n", "\r", "\n"], "\r\n", $rawMessage));

        fwrite($socket, $rawMessage . "\r\n.\r\n");
        smtpExpect($socket, [250], 'message body');
        smtpCommand($socket, 'QUIT', [221], 'QUIT');
    } finally {
        fclose($socket);
    }
}

$rawInput = file_get_contents('php://input');
$payload = [];
if (is_string($rawInput) && trim($rawInput) !== '') {
    $decoded = json_decode($rawInput, true);
    if (is_array($decoded)) {
        $payload = $decoded;
    }
}
if ($payload === []) {
    $payload = $_POST;
}

$name = trim((string) ($payload['name'] ?? ''));
$phoneRaw = trim((string) ($payload['phone'] ?? ''));
$email = cleanHeaderValue((string) ($payload['email'] ?? ''));
$config = trim((string) ($payload['config'] ?? 'Pristine Towers')) ?: 'Pristine Towers';
$visitDate = trim((string) ($payload['visitDate'] ?? ''));
$message = trim((string) ($payload['message'] ?? ''));
$source = trim((string) ($payload['source'] ?? 'Website Enquiry Form'));

$nameLen = function_exists('mb_strlen') ? mb_strlen($name, 'UTF-8') : strlen($name);
if ($nameLen < 2) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Please enter your full name.']);
    exit;
}

$phoneNormalized = normalizeIndianPhone($phoneRaw);
if (!preg_match('/^[6-9]\d{9}$/', $phoneNormalized)) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Please enter a valid 10-digit Indian mobile number.']);
    exit;
}

if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Please enter a valid email address.']);
    exit;
}

$fileEnv = loadEnvFile(__DIR__ . '/.env');
$smtpCfg = [
    'host'      => getConfig($fileEnv, 'SMTP_HOST', 'smtp.gmail.com'),
    'port'      => getConfig($fileEnv, 'SMTP_PORT', '587'),
    'secure'    => getConfig($fileEnv, 'SMTP_SECURE', 'tls'),
    'user'      => getConfig($fileEnv, 'SMTP_USER'),
    'pass'      => getConfig($fileEnv, 'SMTP_PASS'),
    'fromName'  => getConfig($fileEnv, 'SMTP_FROM_NAME', 'Pristine tower'),
    'fromEmail' => getConfig($fileEnv, 'SMTP_FROM_EMAIL'),
    'toEmail'   => getConfig($fileEnv, 'MAIL_TO_EMAIL'),
];

if ($smtpCfg['user'] === '' || $smtpCfg['pass'] === '' || $smtpCfg['fromEmail'] === '' || $smtpCfg['toEmail'] === '') {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Mail server configuration is incomplete. Please configure .env on the server.']);
    exit;
}

date_default_timezone_set('Asia/Kolkata');
$submittedAt = date('d M Y, h:i A T');

$textLines = [
    'New Lead Enquiry - Pristine Towers (Global City, Virar West)',
    '----------------------------------------------------------',
    "Full Name: {$name}",
    "Mobile Number: +91 {$phoneNormalized}",
    "Email Address: {$email}",
    "Interested In: {$config}",
];
if ($visitDate !== '') {
    $textLines[] = "Preferred Visit Date: {$visitDate}";
}
if ($message !== '') {
    $textLines[] = "Message: {$message}";
}
$textLines[] = "Source: {$source}";
$textLines[] = "Submitted At: {$submittedAt}";

$e = static fn(string $v): string => htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

$optionalRows = '';
if ($visitDate !== '') {
    $optionalRows .= '<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;width:36%;">Preferred Visit Date</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">' . $e($visitDate) . '</td></tr>';
}
if ($message !== '') {
    $optionalRows .= '<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;vertical-align:top;">Message</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">' . nl2br($e($message)) . '</td></tr>';
}

$htmlBody = '<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f3f0e9;font-family:Arial,Helvetica,sans-serif;">'
    . '<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #dfd7c7;border-radius:10px;overflow:hidden;">'
    . '<div style="background:#1D0407;padding:20px 24px;border-bottom:3px solid #C6A46C;">'
    . '<p style="margin:0 0 4px;font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#C6A46C;">Pristine Towers &bull; Global City, Virar West</p>'
    . '<h2 style="margin:0;font-size:20px;color:#ffffff;">New Website Enquiry Received</h2>'
    . '</div>'
    . '<table style="width:100%;border-collapse:collapse;font-size:14px;">'
    . '<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;width:36%;">Full Name</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">' . $e($name) . '</td></tr>'
    . '<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;">Mobile Number</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;"><a href="tel:+91' . $e($phoneNormalized) . '" style="color:#1E6B47;font-weight:600;text-decoration:none;">+91 ' . $e($phoneNormalized) . '</a></td></tr>'
    . '<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;">Email Address</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;"><a href="mailto:' . $e($email) . '" style="color:#1E6B47;text-decoration:none;">' . $e($email) . '</a></td></tr>'
    . '<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;">Configuration</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">' . $e($config) . '</td></tr>'
    . $optionalRows
    . '<tr><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;font-weight:600;color:#202D29;">Form Source</td><td style="padding:10px 14px;border-bottom:1px solid #ece7dc;color:#333;">' . $e($source) . '</td></tr>'
    . '<tr><td style="padding:10px 14px;font-weight:600;color:#202D29;">Submitted At</td><td style="padding:10px 14px;color:#555;">' . $e($submittedAt) . '</td></tr>'
    . '</table>'
    . '</div></body></html>';

try {
    sendViaSmtp($smtpCfg, [
        'subject'      => "New Pristine Towers Enquiry - {$name} ({$config})",
        'replyToName'  => $name,
        'replyToEmail' => $email,
        'textBody'     => implode("\r\n", $textLines),
        'htmlBody'     => $htmlBody,
    ]);
    echo json_encode([
        'ok'      => true,
        'message' => 'Thank you! Your enquiry has been sent to our sales team.',
    ]);
} catch (Throwable $err) {
    $techMsg = "[Pristine Towers SMTP] ({$source}) " . $err->getMessage();
    error_log($techMsg);
    $logDir = __DIR__ . '/logs';
    if (is_dir($logDir) || @mkdir($logDir, 0750, true)) {
        @file_put_contents($logDir . '/enquiry-errors.log', '[' . date('c') . '] ' . $techMsg . PHP_EOL, FILE_APPEND);
    }
    http_response_code(500);
    echo json_encode([
        'ok'    => false,
        'error' => 'Unable to send enquiry right now. Please try again or contact us on +91 97303 69917.',
    ]);
}
