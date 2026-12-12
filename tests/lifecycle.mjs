// Playwright enables focus emulation for its pages, forcing them to stay
// visible. Use a separate, browser-owned target in the same Chromium instance
// so the game receives trusted visibility events when Chrome freezes it.
export function sessionCommands(controller, sessionId) {
  let seq = 0;
  return (method,params = {}) => new Promise((resolve,reject) => {
    const id = ++seq;
    const event = 'Target.receivedMessageFromTarget';
    function receive(packet) {
      if (packet.sessionId !== sessionId) return;
      const msg = JSON.parse(packet.message);
      if (msg.id !== id) return;
      clearTimeout(timer);
      controller.off(event,receive);
      if (msg.error) reject(new Error(method + ' ' + msg.error.message));
      else resolve(msg.result);
    }
    const timer = setTimeout(() => {
      controller.off(event,receive);
      reject(new Error(method+' timed out'));
    },45_000);
    controller.on(event,receive);
    controller.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})})
      .catch(error => receive({sessionId,message:JSON.stringify({id,error:{message:error.message}})}));
  });
}
