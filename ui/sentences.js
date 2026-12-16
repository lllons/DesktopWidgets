// Picks the one sentence under the pies. First matching rule wins; a line returning null is skipped.
// ctx: W/S = weekly/session used %, gap = W minus weekly pace (points), left = weekly % left,
//      nowDay/usedDay = weekday today / weekday the week's pace would be at if it matched your usage.
const pct = (n) => n.toFixed(1);
const RULES = [
  { when: (c) => c.W >= 95, lines: [
    (c) => `EMERGENCY USAGE ONLY ${pct(c.W)}% USED`,
    (c) => `🚨 WEEK ALMOST GONE, ${pct(c.W)}% USED, EMERGENCY USAGE ONLY`,
  ] },
  { when: (c) => c.S >= 95, lines: [
    (c) => `5-HOUR LIMIT ALMOST HIT, ${pct(c.S)}% USED, WAIT FOR THE RESET`,
    (c) => `⛔ Session maxed at ${pct(c.S)}%, it refills in ${c.sessReset}`,
  ] },
  { when: (c) => c.W >= 88, lines: [
    () => "Nearly at limit, try to save usage",
    () => "Running on fumes this week, save usage for what matters 🪫",
    () => "Almost out for the week, only the important stuff now",
  ] },
  { when: (c) => c.hoursToReset <= 6 && c.left >= 10, lines: [
    () => "About a session left before the week resets, use what's left 🔥",
    () => "One last session before the reset, spend it, don't waste it",
  ] },
  { when: (c) => c.hoursToReset <= 24 && c.left >= 20, lines: [
    (c) => `Last day of the week and ${Math.round(c.left)}% is still unused, go build something 🚀`,
    () => "Reset is close and plenty is left, time to spend it",
  ] },
  { when: (c) => c.gap >= 25, lines: [
    (c) => c.nowDay !== c.usedDay ? `Nearly ${c.nowDay} but your usage is tracking like ${c.usedDay}, SLOW DOWN` : null,
    (c) => c.nowDay !== c.usedDay ? `It's ${c.nowDay} and you're using like it's ${c.usedDay} 🛑` : null,
    () => "Way ahead of schedule, slow down or the week runs dry",
  ] },
  { when: (c) => c.gap >= 12, lines: [
    () => "Running hot, you're burning faster than the week allows, ease off",
    (c) => `About ${Math.round(c.gap)}% ahead of pace, slow down to make it to the reset`,
    () => "Spending faster than the clock, pace yourself 🐢",
  ] },
  { when: (c) => c.S >= 80 && c.gap < 5, lines: [
    () => "Session almost full but the week is healthy, a short break and it refills",
    () => "Plenty of week left, this session is just about done though ⏳",
  ] },
  { when: (c) => c.gap <= -25, lines: [
    () => "Falling behind, increase your workload, a lot of usage is going unused 📉",
    (c) => c.nowDay !== c.usedDay ? `It's ${c.nowDay} but you're tracking like ${c.usedDay}, speed up` : null,
    () => "Big pile of unused usage so far, give Claude more to do",
  ] },
  { when: (c) => c.gap <= -12, lines: [
    () => "Falling behind a bit, room to increase the workload",
    () => "Under-using the week, throw some bigger tasks at it",
    (c) => `${Math.round(c.left)}% of the week is still left, keep it flowing 🏃`,
  ] },
  { when: (c) => c.weekElapsed < 0.15 && Math.abs(c.gap) < 12, lines: [
    () => "Tracking good for the start of this week, keep it up",
    () => "Fresh week and right on track, nice start ✨",
  ] },
  { when: (c) => c.S < 8 && c.sessElapsed < 0.2, lines: [
    () => "Fresh session, full tank ⛽",
    () => "New 5-hour window just opened, make it count",
  ] },
  { when: (c) => Math.abs(c.gap) < 3, lines: [
    () => "Dead on pace, exactly how to land the week at full usage 🎯",
    () => "Perfectly paced, keep doing exactly this",
  ] },
  { when: (c) => c.gap >= 3, lines: [
    () => "A touch ahead of pace, totally fine, just keep an eye on it",
    () => "Slightly ahead of schedule, no need to change anything yet 👀",
  ] },
  { when: () => true, lines: [
    () => "A little behind pace, there's room to use more",
    () => "Slightly under pace, feel free to use more 🌱",
  ] },
];

function pickSentence(ctx, now = Date.now()) {
  const rule = RULES.find((r) => r.when(ctx));
  const lines = rule.lines.map((f) => f(ctx)).filter(Boolean);
  return lines[Math.floor(now / 1800000) % lines.length]; // rotates every 30 min
}
