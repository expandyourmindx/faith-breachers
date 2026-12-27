import { RunState } from '../game/runState';
import { audioBus } from './events';

/** Turns the big moments of a run, and every menu button, into sound events. */
export function bindRunSounds(run: RunState): void {
  run.on('phase:change', ({ to }) => {
    if (to === 'explore') audioBus.emit('portal:cross', {});
    else if (to === 'holdout') audioBus.emit('altar:start', {});
    else if (to === 'relic_dropped') audioBus.emit('altar:lightning', {});
    else if (to === 'extract') audioBus.emit('relic:pickup', {});
    else if (to === 'victory') audioBus.emit('run:victory', {});
  });
  run.on('breach:reach', (position) => audioBus.emit('breach:open', { position }));
  run.on('poi:captured', () => audioBus.emit('poi:captured', {}));
  run.on('player:levelup', ({ level }) => audioBus.emit('player:levelup', { level }));
  run.on('relic:held', () => audioBus.emit('power:gain', { id: 'relic' }));
  document.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest?.('button')) audioBus.emit('ui:click', {});
  });
}
