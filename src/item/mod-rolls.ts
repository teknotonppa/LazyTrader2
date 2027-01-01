/**
 * A modifier's line without what it can roll, and those ranges apart (LazyTrader 2's Wraeclast theme):
 * "Adds 17(12-19) to 30(22-32) Physical Damage" → "Adds 17 to 30 Physical Damage" and "12–19, 22–32".
 */
export function splitRolls(line: string): { text: string; rolls: string } {
  const rolls: string[] = [];
  const text = line.replace(/(\d)\((-?\d[\d.,]*)[-–](-?\d[\d.,]*)\)/g, (_, digit: string, from: string, to: string) => {
    rolls.push(`${from}–${to}`);
    return digit;
  });
  return { text, rolls: rolls.join(", ") };
}
