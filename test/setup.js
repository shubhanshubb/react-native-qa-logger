// Runs the compiled library in Node with small stand-ins for React Native.
const Module = require('module');

const stubs = {
  'react-native': { Share: { share: async () => ({}) }, Platform: { OS: 'ios' } },
  '@react-native-clipboard/clipboard': { default: { setString() {} } },
};
const load = Module._load;
Module._load = function (request, ...rest) {
  return stubs[request] || load.call(this, request, ...rest);
};

global.__DEV__ = true;
global.self = global;

class FakeXHR {
  constructor() {
    this.listeners = {};
    this.responseType = '';
    this.status = 0;
  }
  open(method, url) {
    this.url = url;
  }
  setRequestHeader() {}
  addEventListener(event, listener) {
    (this.listeners[event] = this.listeners[event] || []).push(listener);
  }
  getAllResponseHeaders() {
    return 'content-type: application/json\r\nx-note: a: b\r\n';
  }
  getResponseHeader(name) {
    return name.toLowerCase() === 'content-type' ? 'application/json' : null;
  }
  fire(event) {
    if (this[`on${event}`]) this[`on${event}`]();
    (this.listeners[event] || []).forEach(listener => listener.call(this));
  }
  send() {
    setTimeout(() => {
      const failure = ['timeout', 'abort', 'error'].find(name => this.url.includes(name));
      if (failure) return this.fire(failure);
      this.status = 200;
      this.statusText = 'OK';
      this.responseText = this.response = '{"ok":true}';
      this.fire('load');
    }, 2);
  }
}
global.XMLHttpRequest = FakeXHR;

// The fetch implementation React Native ships, running on the XHR above.
for (const name of ['fetch', 'Headers', 'Request', 'Response']) delete global[name];
const { fetch, Headers, Request, Response } = require('whatwg-fetch');
Object.assign(global, { fetch, Headers, Request, Response });

exports.wait = ms => new Promise(resolve => setTimeout(resolve, ms));
