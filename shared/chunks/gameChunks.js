// Game chunks: the pieces a finished or abandoned game is sent in, and the rebuild of a game record from them.
// Responsibility: turn the ordered chunks of one game into the GameRecord that engine.gameRecord() would have produced.
// This file imports nothing so it loads unchanged in the browser bundle and in Node.

/**
 * @param {string} scoringVersion Scoring version the game was played under (carried by chunk 0).
 * @param {readonly { seq: number, levels: readonly object[], final?: object }[]} chunks
 * @returns {object} A GameRecord.
 */
export function rebuildGameRecord(scoringVersion, chunks) {
  const ordered = [...chunks].sort((a, b) => a.seq - b.seq);
  const finalChunk = ordered.find((chunk) => chunk.final);
  if (!finalChunk) throw new Error('Game chunks have no final chunk; the game cannot be rebuilt');
  const final = finalChunk.final;

  const levelParts = new Map();
  for (const chunk of ordered) {
    for (const level of chunk.levels) {
      if (!levelParts.has(level.index)) levelParts.set(level.index, { start: undefined, events: [] });
      const part = levelParts.get(level.index);
      if (level.start) part.start = level.start;
      part.events.push(...level.events);
    }
  }

  const indexes = [...levelParts.keys()].sort((a, b) => a - b);
  for (const index of indexes) {
    if (!levelParts.get(index).start) {
      throw new Error(`Game chunks have events for level ${index} but no level start`);
    }
  }

  const levels = indexes.map((index, position) => {
    const { start, events } = levelParts.get(index);
    const nextIndex = indexes[position + 1];
    const next = nextIndex === undefined ? undefined : levelParts.get(nextIndex).start;
    return {
      settings: start.settings,
      startSeconds: start.startSeconds,
      endSeconds: next ? next.startSeconds : final.durationSeconds,
      score: (next ? next.startScore : final.finalScore) - start.startScore,
      events,
    };
  });

  return structuredClone({
    scoringVersion,
    durationSeconds: final.durationSeconds,
    finalScore: final.finalScore,
    levels,
  });
}
