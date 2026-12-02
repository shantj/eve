(events) => {
  const opened = new Set();
  const returned = new Set();
  if (Array.isArray(events)) {
    for (const event of events) {
      if (event === null || typeof event !== 'object' || Array.isArray(event)) continue;
      const { kind, visitor } = event;
      if (typeof visitor !== 'string' || visitor.length === 0) continue;
      if (kind === 'open') opened.add(visitor);
      else if (kind === 'return' && opened.has(visitor)) returned.add(visitor);
    }
  }
  return { opens: opened.size, returns: returned.size };
}