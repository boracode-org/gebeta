# Gebeta · Would You Ship It? 01

[Watch the episode and read the test bench](https://boracode.ai/blog/gebeta) · [Play both games](https://boracode-org.github.io/gebeta/) · [Game A](https://boracode-org.github.io/gebeta/games/q4pi-r1/index.html) · [Game B](https://boracode-org.github.io/gebeta/games/q4cc-r1/index.html) · [Trace index](traces/index.json)

Play a move, cover the number beside a pit and count the stones. Which board would you send to a friend?

<details>
<summary>See the two grades</summary>

A passed 18/18 automated checks. B passed 17/18. The only difference in the checklist was animation speed. The automated demo recorded 59.9 frames per second for A and 5.5 for B. The cutoff was 30. Those measurements describe the original test environment. Your device can give different results.

Both games used Qwen4-35B-A3B, IQ4R-V4 quantization, DFlash2 and Radiance 2.6.0 on a 32 GB AMD Radeon AI PRO R9700. The coding tools were pi 1.8.0 (A) and Claude Code 2.1.314 (B). This is one comparison. It cannot rank the tools. Neither grade measures how easily a person can count stones.

</details>

## Play locally

From the repository root, start a static HTTP server, for example with `python3 -m http.server 8000 --bind 127.0.0.1`. Open the root page in a WebGL-capable browser on that computer. Each game opens separately. There are no accounts, billing keys or build steps. Browser storage restrictions can interrupt a few of the original games.

## Sixteen games, eight traces

The brief gave each setup up to 60 minutes to build and 20 minutes to handle a change request. Each trace covers **run 1**. The score is the second automated check after that change request. Later variants have no score in this table. A missing game stays missing even if its trace contains passing checks.

| Model | Coding tool | Play a build | Run 1 | Trace |
|---|---|---|---:|---|
| Qwen4-35B-A3B | pi 1.8.0 | [1](https://boracode-org.github.io/gebeta/games/q4pi-r1/index.html) | 18/18 | [312 turns](traces/q4pi.json) |
| Qwen4-35B-A3B | Claude Code 2.1.314 | [1](https://boracode-org.github.io/gebeta/games/q4cc-r1/index.html) | 17/18 | [317 turns](traces/q4cc.json) |
| Qwen4-35B-A3B + LoRA | pi 1.8.0 | [1](https://boracode-org.github.io/gebeta/games/q4pilora-r1/index.html) · [2](https://boracode-org.github.io/gebeta/games/q4pilora-r2/index.html) | 16/18 | [170 turns](traces/q4pilora.json) |
| Inkling-2-mini | pi 1.7.0 | [1](https://boracode-org.github.io/gebeta/games/inkpi2-r1/index.html) | 16/18 | [350 turns](traces/inkpi2.json) |
| Inkling-2-mini | Claude Code 2.1.314 | No playable build | 6/18 | [209 turns](traces/inkbash.json) |
| Claude Opus 5.5 | Claude Code 2.1.314 | [1](https://boracode-org.github.io/gebeta/games/opus-r1/index.html) · [2](https://boracode-org.github.io/gebeta/games/opus-r2/index.html) · [3](https://boracode-org.github.io/gebeta/games/opus-r3/index.html) | 17/18 | [94 turns](traces/opus.json) |
| Claude Sonnet 5.5 | Claude Code 2.1.314 | [1](https://boracode-org.github.io/gebeta/games/sonnet-r1/index.html) · [2](https://boracode-org.github.io/gebeta/games/sonnet-r2/index.html) · [3](https://boracode-org.github.io/gebeta/games/sonnet-r3/index.html) | 17/18 | [27 turns](traces/sonnet.json) |
| Claude Haiku 5.5 | Claude Code 2.1.314 | [1](https://boracode-org.github.io/gebeta/games/haiku-r1/index.html) · [2](https://boracode-org.github.io/gebeta/games/haiku-r2/index.html) · [3](https://boracode-org.github.io/gebeta/games/haiku-r3/index.html) · [4](https://boracode-org.github.io/gebeta/games/haiku-r4/index.html) · [5](https://boracode-org.github.io/gebeta/games/haiku-r5/index.html) | 16/18 | [221 turns](traces/haiku.json) |

## Read a trace

- Start at [the index](traces/index.json). Its SHA-256 values cover the exact bytes of the eight JSON files. With Node.js installed, run `node --test tests/games.test.mjs tests/release.test.mjs` to verify the files, links, scores and trace summaries.
- Look under `phases.phase2.grade.checks` for individual checks. `demo_fps` describes animation. `tokens.output_per_busy_s` describes model output over busy request time. Those clocks measure different things.
- `first_playable_s` gives a window between snapshots. `null` means the field was unavailable. Timing starts over for each phase. pi records the assistant message time. Claude Code records the first assistant event.
- Each turn gives an ordinal, a relative time, tool categories and a stop category when reported. Tool requests can fail. A retry event, a retry after context compaction and a tool error are separate observations. Cached input is included in the input count. Optional polish work is separate from both scored phases.
- The files include 1,700 scored turns. They are deliberately lossy projections. Prompt text, responses, reasoning, file contents, tool arguments and results, original identifiers, paths, host details and wall-clock timestamps are excluded. Hardware model and software versions remain so the measurements make sense. You can audit the recorded checks here. Re-running the private grader would require more than these files.

## Credits and scope

These are different interpretations of a single Gebeta brief. Rules and names vary between players. The games are preserved with their original program logic. The distribution removes bundled font files and related font-loading rules, so text can look different. Three.js r170 is distributed with its MIT notice in each build. Each other work retains its existing rights. No model weights or training set are included.

[Back to Boracode](https://boracode.ai/)
