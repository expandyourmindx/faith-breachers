// Event bus. Events are plain, serializable objects: { type, tick, ...data }.
// emit() queues during a sim tick; flush() delivers the batch to subscribers
// after the tick and returns it. publish() delivers a batch that was flushed
// elsewhere (e.g. received from a transport).

const EMPTY = Object.freeze([]);

export function createEventBus() {
  let queue = [];
  const subscribers = new Map(); // type -> Set<callback>; '*' receives every event.

  function deliverTo(set, event) {
    if (!set) return;
    for (const cb of set) {
      try {
        cb(event);
      } catch (err) {
        console.error(`[events] Subscriber for "${event.type}" threw:`, err);
      }
    }
  }

  function deliver(events) {
    for (const event of events) {
      deliverTo(subscribers.get(event.type), event);
      deliverTo(subscribers.get('*'), event);
    }
  }

  return {
    emit(event) {
      queue.push(event);
    },
    flush() {
      if (queue.length === 0) return EMPTY;
      const batch = queue;
      queue = [];
      deliver(batch);
      return batch;
    },
    publish(events) {
      deliver(events);
    },
    on(type, callback) {
      if (!subscribers.has(type)) subscribers.set(type, new Set());
      subscribers.get(type).add(callback);
      return () => subscribers.get(type)?.delete(callback);
    },
  };
}
