const crypto = require("crypto");

// Sin caracteres confusos (0/O, 1/l/I). 10 caracteres ≈ 50 bits, con generador criptográfico.
const CHARS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generarPassword(largo = 10) {
  let pass = "";
  for (let i = 0; i < largo; i++) pass += CHARS[crypto.randomInt(CHARS.length)];
  return pass;
}

module.exports = { generarPassword };
