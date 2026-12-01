// Run with the unpackaged Electron, which still has the extra file privileges: it
// stores things for the browser window the way versions up to 1.10.8 did, from a
// page loaded as a local file.
//   electron tests/packaged/earlier-storage.cjs <profile folder> <entries.json>
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, session } = require('electron');

const [userData, dataFile] = process.argv.slice(-2);
app.setPath('userData', userData);

app.whenReady().then(async () => {
  const entries = fs.readFileSync(dataFile, 'utf8');
  const page = path.join(path.dirname(dataFile), 'earlier.html');
  fs.writeFileSync(page, '<!doctype html><meta charset="utf-8">');
  const win = new BrowserWindow({ show: false });
  await win.loadFile(page);
  const stored = await win.webContents.executeJavaScript(
    `for (const [key, value] of ${entries}) localStorage.setItem(key, value); localStorage.length`);
  session.defaultSession.flushStorageData();
  console.log(`stored ${stored}`);
  setTimeout(() => app.quit(), 2000);
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
