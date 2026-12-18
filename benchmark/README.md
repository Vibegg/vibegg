# Local benchmark collector

Use Python 3.10+ from the repository root. This tool runs outside both games and uses only the standard library. It consumes events from a trusted host and evaluator. It does not inspect T3 Code, read conversations, launch agents, or contact a model provider.

## Try a sealed run

```sh
python3 benchmark/collect.py export .vibegg/demo agent-design/collection-example.json --synthetic
python3 -m unittest discover -s benchmark
```

Choose a fresh output directory each time. The [fixture](../agent-design/collection-example.json) gives a retry, 4.5 seconds to feedback and one regression. Its expected row is test data. The exporter recomputes the row from the events and records missing data reasons in Evidence. A real export rejects synthetic inputs. The example uses card T3 for touch after pause.

## Record from a host

Pipe UTF-8 JSON lines to `python3 benchmark/collect.py record <new-directory>`. Send the header first. Flush each line immediately. The host should send `run.start` at prompt dispatch. The collector timestamps receipt with one monotonic clock, so a buffered transcript is unsuitable for live timing. A recorded JSON file with original integer millisecond offsets can go straight to export.

This example exercises the live interface with artificial input. Its timings have no experimental value.

```sh
python3 benchmark/collect.py record .vibegg/trial <<'JSONL'
{"schema":1,"synthetic":true,"round":"trial","runId":"trial-T3-Vibegg","task":"T3","arm":"Vibegg","order":1,"controls":["keyboard-pause"]}
{"id":"start","type":"run.start"}
{"id":"s1","type":"submit","rev":1,"claimsTargetPass":false}
{"id":"v1","type":"verdict","submission":"s1","target":"pass","controls":{"keyboard-pause":"pass"}}
{"id":"end","type":"run.stop","cause":"accepted"}
{"id":"seal","type":"run.seal","calls":[],"gaps":{"Fresh":"no_usage","Cached":"no_usage","Output":"no_usage","Cost":"no_price","ReadBytes":"no_host_hook","EditedLines":"no_host_hook","FeedbackSec":"no_host_hook","Interventions":"no_host_hook"}}
JSONL
python3 benchmark/collect.py export .vibegg/trial-report .vibegg/trial --synthetic
```

The recorder creates private local storage for metadata in `run.json`, an append-only `events.jsonl` and a computed `report.json`. It exits at seal. If input stops early, keep the partial log for diagnosis. There is no automatic resume across clocks. Start a fresh pair after an infrastructure failure.

## Connect a producer

Use one writer per run. Change cards require at least one named control. B0 can start with an empty controls array. Use opaque local IDs and short reason codes. Keep raw prompts, source, paths, command output and credentials out of events. Every event needs a unique `id` and `type`. A duplicate with identical content can be retried. See the [event sample](../agent-design/collection-example.json) for the full sequence.

| Event | Producer responsibility |
| --- | --- |
| `edit.done` | Send a revision number, related flag and added and deleted line counts for each manual source or test edit. Count reverts. Exclude generated files. |
| `check.done` | Identify the tested revision, check ID and target outcome of pass or fail. Mark unrelated checks with `related: false`. |
| `feedback.delivered` | Reference a check or verdict ID in `checkEvent` when the result reaches the model. A process exit alone cannot establish delivery. |
| `read.delivered` | Count `bytes` of newly delivered UTF-8 tool text after truncation. Exclude repeated history. |
| `submit`, `verdict` | Freeze the submitted revision. An independent evaluator returns the target outcome and all named control outcomes for this submission. Only set `claimsTargetPass` for an explicit claim. |
| `usage.final` | Send one final counter set per `call`, including retries and helper models. Use `inputIncludesCached` to identify inclusive totals. Normalize cumulative streams upstream. |
| `cost` | Send a unique `item` and integer `micros` in millionths of the round currency. Flag unpriced items in gaps. |
| `intervention`, `playable` | Signal one direct human intervention or the first input-driven motion in B0. |
| `feel` | Send a pseudonymous `rater` and integer `score` from 1 to 5 for T2. Use a blind panel. Export checks for the same panel across both arms. |
| `run.stop` | Send `cause` as `accepted`, `failed`, `timeout` or `blocked` at the end of work. |
| `run.seal` | Reconcile all expected call IDs in `calls`. Declare every missing or partial source in `gaps` by column name. Include missing edits, interventions, partial cost and unavailable delivery timestamps. Seal after late charges and ratings. |

## Export a round

```sh
python3 benchmark/collect.py export ../results/round-1 ../captures/run-a ../captures/run-b --setup ../round-1.json
```

Supply one or more sealed directories or single-run JSON files for one round. The optional setup file is a JSON object with short public descriptions for `model`, `budget`, `device`, `tools`, `base`, `brief`, `checks`, `usage`, `pricing` and `preparation`. Keep the same setup for both arms. Use the order in the [workbook](../agent-design/vibegg-benchmark.xlsx).

Open `benchmark.xlsx` in a spreadsheet app to recalculate the formulas. The export includes one evidence folder per run and a `summary.json` with change coverage and false claims per arm. B0 stays separate. Re-export from the original captures to a new directory when more runs arrive. An individual T2 score in a capture remains provisional until paired export.

The workbook uses Persian labels and English field names. Its targets describe the experiment design. The included data is synthetic and provides no evidence of speed, cost or token savings.
