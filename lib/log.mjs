// The log goes to standard output. The token never gets into it, also not inside an error of somebody else's code.
const TOKENISH = /[\w-]{18,}\.[\w-]{4,}\.[\w-]{20,}/g;
export function createLog(token = null, write = (line) => process.stdout.write(`${line}\n`)) {
  return (text) => {
    let s = String(text);
    if (token) s = s.split(token).join('[token]');
    write(s.replace(TOKENISH, '[token]').replace(/[\r\n]+/g, ' ').slice(0, 500));
  };
}
