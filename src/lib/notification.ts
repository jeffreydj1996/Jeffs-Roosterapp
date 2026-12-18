import nodemailer from "nodemailer";
export async function sendWhatsApp(
  _to: string,
  _message: string,
): Promise<never> {
  throw new Error("WhatsApp is not configured");
}
export async function sendEmail(to: string, subject: string, text: string) {
  const host = process.env.SMTP_HOST,
    port = Number(process.env.SMTP_PORT || 587),
    from = process.env.EMAIL_FROM;
  if (!host || !from) throw new Error("SMTP is not configured");
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return transporter.sendMail({ from, to, subject, text });
}
