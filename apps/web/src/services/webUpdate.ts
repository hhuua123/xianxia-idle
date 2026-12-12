// Keep a running game on its current JS until the player chooses to reload.
let registration: ServiceWorkerRegistration | undefined;

function installed(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const changed = () => {
      if (worker.state === 'installing') return;
      worker.removeEventListener('statechange', changed);
      if (worker.state === 'redundant') reject(Error('更新未校验通过，继续使用当前版本'));
      else resolve();
    };
    worker.addEventListener('statechange', changed);
    changed();
  });
}

export async function checkWebUpdate() {
  if (registration) await registration.update();
  else registration = await navigator.serviceWorker.register('/game-sw.js', { updateViaCache: 'none' });
  if (registration.installing) await installed(registration.installing);
  const waiting = registration.waiting;
  if (!waiting || !registration.active) return null;
  return new Promise<string>((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      channel.port1.close();
      reject(Error('获取更新版本超时，请重试'));
    }, 8000);
    channel.port1.onmessage = event => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(String(event.data).slice(0, 8));
    };
    waiting.postMessage('version', [channel.port2]);
  });
}

export async function activateWebUpdate() {
  const waiting = registration?.waiting;
  if (waiting) {
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        if (waiting.state !== 'activated' && waiting.state !== 'redundant') return;
        clearTimeout(timer);
        waiting.removeEventListener('statechange', done);
        if (waiting.state === 'activated') resolve();
        else reject(Error('更新已变化，请重新检查'));
      };
      const timer = window.setTimeout(() => {
        waiting.removeEventListener('statechange', done);
        reject(Error('切换超时，请重新检查'));
      }, 15000);
      waiting.addEventListener('statechange', done);
      waiting.postMessage('apply');
      done();
    });
  }
  location.replace('/');
}
