const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');

const source = fs.readFileSync(require('node:path').join(__dirname, 'agent.js'), 'utf8');
const start = source.indexOf('ZKLibTCP.prototype.readWithBuffer =');
const end = source.indexOf('function parseZKTimeToDate', start);
assert(start >= 0 && end > start);

class ZKLibTCP {
  constructor() {
    this.socket = new EventEmitter();
    this.replyId = 0;
    this.sessionId = 1;
  }
  requestData() {
    const reply = Buffer.alloc(21);
    reply.writeUInt32LE(4, 17);
    return Promise.resolve(reply);
  }
  sendChunkRequest() {
    const packet = Buffer.alloc(28);
    packet.writeUInt16LE(20, 4);
    packet.set([1, 2, 3, 4], 24);
    setImmediate(() => this.socket.emit('data', packet));
  }
}

const COMMANDS = { CMD_DATA_WRRQ: 1, CMD_DATA: 2, CMD_ACK_OK: 3, CMD_PREPARE_DATA: 4 };
const MAX_CHUNK = 1024;
const createTCPHeader = () => Buffer.alloc(0);
const decodeTCPHeader = () => ({ commandId: COMMANDS.CMD_PREPARE_DATA });
const checkNotEventTCP = () => false;
eval(source.slice(start, end));

(async () => {
  const client = new ZKLibTCP();
  for (let i = 0; i < 12; i++) {
    const result = await client.readWithBuffer(Buffer.alloc(0));
    assert.deepEqual([...result.data], [1, 2, 3, 4]);
    assert.equal(result.err, null);
    assert.equal(client.socket.listenerCount('data'), 0);
    assert.equal(client.socket.listenerCount('error'), 0);
    assert.equal(client.socket.listenerCount('close'), 0);
  }
  for (const event of ['error', 'close']) {
    const interrupted = new ZKLibTCP();
    interrupted.sendChunkRequest = () => setImmediate(() => {
      if (event === 'error') interrupted.socket.emit(event, new Error('connection lost'));
      else interrupted.socket.emit(event);
    });
    const result = await interrupted.readWithBuffer(Buffer.alloc(0));
    assert(result.err instanceof Error);
    assert.equal(interrupted.socket.listenerCount('data'), 0);
    assert.equal(interrupted.socket.listenerCount('error'), 0);
    assert.equal(interrupted.socket.listenerCount('close'), 0);
  }
  console.log('Repeated socket reads cleaned up their listeners.');
})().catch((err) => { console.error(err); process.exitCode = 1; });
