export function cdpWert(antwort, was = 'Runtime.evaluate') {
  if (!antwort) throw new Error(`${was}: keine Antwort von Chrome`);
  if (antwort.error) throw new Error(`${was}: Fehler im Protokoll ${antwort.error.code ?? ''} ${antwort.error.message ?? ''}${antwort.error.data ? ` (${antwort.error.data})` : ''}`.replace(/ +/g, ' ').trim());
  const a = antwort.result?.exceptionDetails;
  if (a) throw new Error(`${was}: Ausnahme in der Seite: ${a.exception?.description ?? a.text ?? 'ohne Text'}`);
  return antwort.result?.result?.value;
}
