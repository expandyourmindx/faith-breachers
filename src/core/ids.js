// Network entity IDs: unique, increasing integers.
// The counter is plain data stored inside host sim state. Only the host sim
// calls allocateId(); guests receive IDs through snapshots and events and
// never mint their own.

export function createIdCounter(start = 1) {
  return { next: start };
}

export function allocateId(counter) {
  const id = counter.next;
  counter.next = id + 1;
  return id;
}
