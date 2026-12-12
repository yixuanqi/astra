// Smoothstep has zero slope at both ends. Short linear segments let us
// reverse an in-flight fade at the current audio sample on a quick return.
export function envelope(param,from,to,at,seconds) {
  param.setValueAtTime(from,at);
  for (let i=1;i<=32;i++) {
    const t=i/32;
    param.linearRampToValueAtTime(from+(to-from)*t*t*(3-2*t),at+t*seconds);
  }
}

export function retarget(param,to,at,seconds) {
  const level=param.value;
  param.cancelScheduledValues(at);
  envelope(param,level,to,at,seconds);
}
