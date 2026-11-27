// Tiny interactive-prompt helpers used by the boot-time master seed.
// Avoid pulling a dependency — readline + a small raw-mode reader gets
// us masked passwords cross-platform.
import readline from 'readline';

const CTRL_C = String.fromCharCode(0x03);
const CTRL_D = String.fromCharCode(0x04);
const BACKSPACE = String.fromCharCode(0x08);
const DEL = String.fromCharCode(0x7f);

export function plainPrompt(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

// Reads a line from stdin without echoing the typed characters; prints `*`
// for each keystroke instead. Works on Windows + POSIX without `stty`.
export function maskedPrompt(question) {
  return new Promise((resolve, reject) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    if (typeof stdin.setRawMode === 'function') {
      stdin.setRawMode(true);
    }
    stdin.resume();
    stdin.setEncoding('utf8');

    let buf = '';
    const cleanup = () => {
      if (typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(!!wasRaw);
      }
      stdin.removeListener('data', onData);
      stdin.pause();
    };

    const onData = (key) => {
      if (key === CTRL_C || key === CTRL_D) {
        cleanup();
        process.stdout.write('\n');
        reject(new Error('Cancelled'));
        return;
      }
      if (key === '\r' || key === '\n') {
        cleanup();
        process.stdout.write('\n');
        resolve(buf);
        return;
      }
      if (key === BACKSPACE || key === DEL) {
        if (buf.length > 0) {
          buf = buf.slice(0, -1);
          process.stdout.write('\b \b');
        }
        return;
      }
      // Anything else: append + mask. Pastes arrive as multi-char chunks.
      buf += key;
      process.stdout.write('*'.repeat(key.length));
    };

    stdin.on('data', onData);
  });
}
