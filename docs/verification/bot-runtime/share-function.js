(input) => {
  if (input === null || typeof input !== 'object' || Array.isArray(input) || !Object.prototype.hasOwnProperty.call(input, 'greeting')) return {};
  const greeting = input.greeting;
  return typeof greeting === 'string' && greeting.trim() !== '' ? { greeting } : {};
}