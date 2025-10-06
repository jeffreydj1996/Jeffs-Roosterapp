import nodemailer from 'nodemailer';

/**
 * Sends a WhatsApp message via configured provider. This is a placeholder; real implementation
 * should call Twilio, MessageBird or Meta Cloud API.
 */
export async function sendWhatsApp(
  to: string,
  message: string,
): Promise<void> {
  const provider = process.env.WHATSAPP_PROVIDER || 'none';
  if (provider === 'none') {
    // WhatsApp disabled, fallback to email or log
    console.log(`WhatsApp disabled. Would send to ${to}: ${message}`);
    return;
  }
  // TODO: implement provider-specific calls
  console.log(`WhatsApp provider ${provider} not configured. Message: ${message}`);
}

/**
 * Sends an email using nodemailer. Uses SMTP configuration from env variables.
 */
export async function sendEmail(to: string, subject: string, text: string) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || '587');
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.EMAIL_FROM || 'no-reply@localhost';
  if (!host || !user || !pass) {
    console.error('SMTP not configured.');
    return;
  }
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465, // true for 465, false for other ports
    auth: { user, pass },
  });
  await transporter.sendMail({ from, to, subject, text });
}