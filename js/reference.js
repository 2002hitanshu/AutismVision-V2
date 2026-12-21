/* Raw model scores of 300 adults from Labeled Faces in the Wild, run through this page's own
   pipeline and stored as percentiles 0 to 100. No photos are kept. The raw score alone calls
   about 70% of those adults "autistic", so for adults only the rank against them is meaningful. */
const ADULTS = [0.0073,0.0679,0.0793,0.1166,0.1582,0.1815,0.2029,0.2437,0.2843,0.3063,0.3225,0.3407,0.3585,0.3882,0.4098,0.4355,0.4609,0.4888,0.5168,0.5407,0.5566,0.5824,0.5913,0.5986,0.6142,0.6403,0.6652,0.6715,0.6781,0.6883,0.7084,0.7155,0.7438,0.765,0.7681,0.7813,0.7837,0.8056,0.81,0.8164,0.8215,0.8295,0.8379,0.8453,0.8477,0.8579,0.8589,0.8642,0.8719,0.8785,0.8805,0.8852,0.8876,0.8955,0.8987,0.9013,0.9044,0.9071,0.9097,0.9119,0.9164,0.9167,0.9184,0.9212,0.9241,0.9258,0.927,0.9314,0.9346,0.9361,0.9377,0.9387,0.9395,0.9406,0.9439,0.9448,0.9481,0.9508,0.9522,0.9547,0.9555,0.9569,0.9596,0.9622,0.9639,0.9656,0.9672,0.9682,0.9701,0.9712,0.9716,0.9722,0.9752,0.9767,0.9778,0.9787,0.9818,0.9833,0.984,0.9899,0.9943];

/* Percentile of a score among ordinary adults, interpolated. */
export function adultRank(score) {
  if (score <= ADULTS[0]) return 0;
  const i = ADULTS.findIndex((v) => v > score);
  return i === -1 ? 100 : i - 1 + (score - ADULTS[i - 1]) / (ADULTS[i] - ADULTS[i - 1]);
}
/* The usual clinical reference limit is the 97.5th percentile. With only n adults that limit is
   itself uncertain, so scores inside its 95% margin (about 95.7 to 99.3) are too close to call. */
const n = 300, limit = 0.975, margin = 1.96 * Math.sqrt((limit * (1 - limit)) / n);
export const CLOSE = (limit - margin) * 100, HIGH = (limit + margin) * 100;
