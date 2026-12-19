/**
 * Classifies a 403 from a player-state or game-chunk write. A `not_signed_in` refusal for the callsign that is
 * signed in to this browser keeps the write queued until the player signs in again. Every other 403 is dropped.
 */

export type WriteRefusalAction = 'keep-signed-out' | 'drop' | 'not-a-refusal';

/** The `error` field of a JSON body, or undefined when the body is not JSON or has no such field. */
function errorCodeOf(bodyText: string): unknown {
  try {
    const parsed: unknown = JSON.parse(bodyText);
    return typeof parsed === 'object' && parsed !== null && 'error' in parsed ? parsed.error : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `itemCallsign` is the callsign the queued write belongs to; `accountCallsign` is the callsign of the last
 * successful sign-in in this browser, or '' when there is none.
 */
export function writeRefusalAction(
  status: number,
  bodyText: string,
  itemCallsign: string,
  accountCallsign: string,
): WriteRefusalAction {
  if (status !== 403) return 'not-a-refusal';
  const signedOutForThisCallsign =
    errorCodeOf(bodyText) === 'not_signed_in' && accountCallsign !== '' && itemCallsign === accountCallsign;
  return signedOutForThisCallsign ? 'keep-signed-out' : 'drop';
}
