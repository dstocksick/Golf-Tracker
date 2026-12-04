/* Gives the app a version made from its own files, so phones can tell when
   theirs is old. Writes it into index.html (the version tag and the ?v= on each
   script) and version.json. Run before committing any change to the app.

   Usage: node scripts/stamp-version.js [--check] */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.join(__dirname, "..");
const file = (name) => path.join(root, name);
const read = (name) => fs.readFileSync(file(name), "utf8");

const html = read("index.html");
const bare = html
    .replace(/(<meta name="app-version" content=")[^"]*(")/, "$1$2")
    .replace(/(<script src="(?:js|functions)\/[^"?]+\.js)(\?v=[^"]*)?(")/g, "$1$3");
const scripts = [...bare.matchAll(/<script src="((?:js|functions)\/[^"]+\.js)"/g)].map((m) => m[1]);
if (!scripts.length || !bare.includes('<meta name="app-version"')) throw new Error("index.html is not as expected.");

// Line endings differ between computers, so they are left out of the version.
const hash = crypto.createHash("sha256");
[bare, ...scripts.map(read)].forEach((text) => hash.update(text.replace(/\r\n/g, "\n")));
const version = hash.digest("hex").slice(0, 10);

const stamped = bare
    .replace(/(<meta name="app-version" content=")(")/, `$1${version}$2`)
    .replace(/(<script src="(?:js|functions)\/[^"]+\.js)(")/g, `$1?v=${version}$2`);
const json = JSON.stringify({version}) + "\n";
const current = stamped === html && fs.existsSync(file("version.json")) && read("version.json").trim() === json.trim();

if (process.argv.includes("--check")) {
  console.log(current ? `Version ${version} is up to date.` : "Version is out of date: run node scripts/stamp-version.js");
  process.exit(current ? 0 : 1);
}
fs.writeFileSync(file("index.html"), stamped);
fs.writeFileSync(file("version.json"), json);
console.log(`Version ${version}`);
