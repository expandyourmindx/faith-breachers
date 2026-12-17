// Transport interface (LocalTransport now, a PeerJS transport at step 13):
//
//   transport.host
//     onCommand(cb(cmd))          commands arriving from any client
//     sendEvents(tick, events)    once per tick, after the sim's events flush
//     sendSnapshot(snapshot)      at SNAPSHOT_RATE
//
//   transport.connect(playerId) -> client
//     playerId                    bound by the transport, never trusted from payloads
//     serverTick                  last tick the client heard about
//     sendCommand(type, payload)  stamps { playerId, tick: serverTick + 1 }
//     onEvents(cb(tick, events)), onSnapshot(cb(snapshot))
//     disconnect()
//
// LocalTransport delivers synchronously in-process. Messages are plain data.

export function createLocalTransport() {
  const commandHandlers = new Set();
  const endpoints = new Set();

  const host = {
    onCommand(cb) {
      commandHandlers.add(cb);
      return () => commandHandlers.delete(cb);
    },
    sendEvents(tick, events) {
      for (const ep of endpoints) ep.receiveEvents(tick, events);
    },
    sendSnapshot(snapshot) {
      for (const ep of endpoints) ep.receiveSnapshot(snapshot);
    },
  };

  function connect(playerId) {
    const eventSubs = new Set();
    const snapshotSubs = new Set();
    let serverTick = 0;

    const endpoint = {
      receiveEvents(tick, events) {
        serverTick = tick;
        for (const cb of eventSubs) cb(tick, events);
      },
      receiveSnapshot(snapshot) {
        if (snapshot.tick > serverTick) serverTick = snapshot.tick;
        for (const cb of snapshotSubs) cb(snapshot);
      },
    };
    endpoints.add(endpoint);

    return {
      playerId,
      get serverTick() {
        return serverTick;
      },
      sendCommand(type, payload = null) {
        const cmd = { playerId, tick: serverTick + 1, type, payload };
        for (const cb of commandHandlers) cb(cmd);
        return cmd;
      },
      onEvents(cb) {
        eventSubs.add(cb);
        return () => eventSubs.delete(cb);
      },
      onSnapshot(cb) {
        snapshotSubs.add(cb);
        return () => snapshotSubs.delete(cb);
      },
      disconnect() {
        endpoints.delete(endpoint);
        eventSubs.clear();
        snapshotSubs.clear();
      },
    };
  }

  return { kind: 'local', host, connect };
}
