import { renderLoop, type Track } from './score';

self.onmessage = ({ data }: MessageEvent<Track>) => {
  const loop = renderLoop(data);
  self.postMessage(loop, { transfer: [loop.left.buffer, loop.right.buffer] });
};
