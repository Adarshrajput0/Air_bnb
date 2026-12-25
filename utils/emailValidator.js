const dns = require("dns").promises;

// Common disposable email domains
const disposableDomains = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "tempmail.com",
  "10minutemail.com",
  "throwawaymail.com",
  "yopmail.com",
  "getnada.com",
  "emailondeck.com",
  "trashmail.com",
  "fakeinbox.com",
  "dispostable.com",
  "maildrop.cc",
]);

// Common email domain spelling mistakes
const domainCorrections = {
  "gamil.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.co": "gmail.com",
  "gmai.com": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "outlok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "hotmai.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
};

const validateEmailDomain = async (email) => {
  try {
    if (!email || typeof email !== "string") {
      return {
        valid: false,
        message: "Please enter a valid email address.",
      };
    }

    const parts = email.trim().toLowerCase().split("@");

    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return {
        valid: false,
        message: "Please enter a valid email address.",
      };
    }

    const domain = parts[1];

    // 1. Check common spelling mistakes
    if (domainCorrections[domain]) {
      return {
        valid: false,
        message: `Did you mean ${parts[0]}@${domainCorrections[domain]}?`,
      };
    }

    // 2. Block disposable email services
    if (disposableDomains.has(domain)) {
      return {
        valid: false,
        message:
          "Temporary email addresses are not allowed. Please use your personal email.",
      };
    }

    // 3. Check domain MX records
    const mxRecords = await dns.resolveMx(domain);

    if (!mxRecords || mxRecords.length === 0) {
      return {
        valid: false,
        message: "This email domain cannot receive emails.",
      };
    }

    return {
      valid: true,
      message: "Email domain is valid.",
    };
  } catch (error) {
    if (
      error.code === "ENOTFOUND" ||
      error.code === "ENODATA" ||
      error.code === "ENOTIMP"
    ) {
      return {
        valid: false,
        message: "This email domain does not exist or cannot receive emails.",
      };
    }

    console.error("Email DNS validation error:", error.message);

    return {
      valid: null,
      message: "Unable to verify the email domain right now. Please try again.",
    };
  }
};

module.exports = validateEmailDomain;
