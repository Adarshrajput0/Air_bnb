const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  service: "gmail",

  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

exports.sendVerificationEmail = async (email, firstName, otp) => {
  return transporter.sendMail({
    from: `"Airbnb Verification" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: "Verify your Airbnb email address",

    html: `
      <!DOCTYPE html>
      <html>
      <body style="margin:0;padding:30px;background:#f7f7f7;font-family:Arial,sans-serif;">

        <div style="max-width:500px;margin:auto;background:white;padding:35px;border-radius:16px;">

          <h1 style="color:#FF385C;text-align:center;">
            airbnb
          </h1>

          <h2 style="color:#222;text-align:center;">
            Verify your email
          </h2>

          <p style="color:#555;line-height:1.6;">
            Hello ${String(firstName).replace(/[&<>"']/g, "")},
          </p>

          <p style="color:#555;line-height:1.6;">
            Thank you for creating an Airbnb account.
            Enter the verification code below to activate your account.
          </p>

          <div style="background:#fff1f2;padding:22px;text-align:center;border-radius:12px;margin:25px 0;">

            <h1 style="letter-spacing:9px;color:#FF385C;margin:0;">
              ${otp}
            </h1>

          </div>

          <p style="color:#777;text-align:center;">
            This OTP expires in <strong>5 minutes</strong>.
          </p>

          <p style="color:#999;font-size:12px;text-align:center;margin-top:30px;">
            If you didn't request this verification, you can ignore this email.
          </p>

        </div>

      </body>
      </html>
    `,
  });
};
