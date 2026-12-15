// A short instruction to paste into the chat that writes the workout, so its
// answer imports cleanly. Optional: other formats import too.
export const PLANNER_INSTRUCTION = `When you give me a workout to train with, write it as plain text in this format (no tables, no bold), so I can paste it into my log:

Day #13

Incline DB Press
Tempo 2 up, 3 down. Rest 2 min.
1. 5 x 45 lbs (warm-up)
2. 8 x 25 lbs
3. 8 x 25 lbs
4. 7 x 25 lbs (1.5 reps) + 1 RIR

Pull-Ups
1. 6
2. 5

Lateral raises x delt cable fly
1. (Right) 15 x 15 lbs + (Left) 15 x 15 lbs + (Delt) 12 x 30 lbs

Rowing
1. 10 min

Rules:
- The exercise name on its own line, then one numbered line per set: reps x weight with the unit (lbs or kg). Reps alone for bodyweight.
- Supersets and pairs are one block; label each movement in every set: (Curl) 15 x 70 lbs + (Pushdown) 15 x 65 lbs.
- Left and right in parentheses when they differ: (Right) ... + (Left) ...
- Cardio and holds as time: 10 min, 45 s.
- Tempo, rest and cues go on a line under the name. Techniques go in parentheses on the set: (1.5 reps), (drop set).
- RIR as a target: + 1 RIR.
- If you haven't chosen a weight, write "weight TBD" instead of guessing.
- Say whether dumbbell weights are per dumbbell, and write "+ machine weight unknown" where a machine adds resistance you can't know.`;
