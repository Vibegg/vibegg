# Working on Vibegg

Start with the requested game and one related test. Use [README.md](./README.md) for setup.

- Create a game from the repository root with `node packages/cli/bin.mjs create <new-directory>`. Follow the generated game's own guide after that.
- For level content, balance or visual changes, edit the game first. Keep delivery rules, steam, scoring, art and presentation local.
- For shared behavior, change the owning source in `packages/` and exercise both `templates/platformer` and `train-seven`. Keep public imports at package boundaries. Generated projects have their own snapshot under `vendor/`.
- Reproduce a bug with the smallest relevant test. Use the actual Phaser scene for collision and landing checks. Sample input once per step. Keep the original press timestamp when a rule depends on an input deadline.
- Run `npm test` at the root for changes to tooling. From a game directory, run its tests and build before using a scenario. For Train Seven, run `node ../packages/cli/bin.mjs scenario pause-release` and `npm run test:e2e`. Use the offline check after regenerating the standalone HTML.
- Keep browser automation and traces outside release code. Report the first observed mismatch, the command that reproduces it and any remaining device checks.
