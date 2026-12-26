# AI Node Factory

Draw a workflow, and have your Claude Code session follow it step by step.

Steps written in a `CLAUDE.md` or a skill are advice that Claude may drift from. Here the workflow is a drawing that the session has to follow: it receives one step at a time, and what a step does not allow is refused.

- **Draw it** by hand, or describe it to Claude, which adds the steps in front of you.
- **Run it** on a request. The page shows where Claude is, what it does, and what it waits for from you.
- **Answer in the page**: questions, commands to allow, files to read, approvals.

## Installing

You need [Claude Code](https://code.claude.com/docs) 2.1.336 or later (tried with 2.1.358), on macOS, Linux or Windows. In a terminal:

```sh
claude plugin marketplace add c18t-com/ai-node-factory
claude plugin install ai-node-factory@c18t
```

To get a new version later: `claude plugin update ai-node-factory@c18t`.

## First workflow

1. In Claude Code, type `/ai-node-factory:start`. The page opens in your browser.
2. Open **Workflows**, then create one, or open one of the examples.
3. Describe it in the conversation, for example "Write a plan, wait for my approval, then build the feature and run the tests". You can also add steps by hand, and undo anything.
4. Go back to **Home**, choose the workflow, write your request and start it.

During a run, ask for a document whenever you want one, for example "Show me the results in a web page": it appears in the conversation, and opens in place of the map.

Keep the terminal open: the session works there, and the page stops with it. While Claude waits for the page, you can still write in the terminal.

Nothing runs in a session until you start the skill there. **Sessions**, in the sidebar, lists those where you did: what each one is on, which ones wait for you, a click to go to its page, and a button to stop one.

| Step         | What it does                                                                            |
| ------------ | --------------------------------------------------------------------------------------- |
| Claude       | Works from your instructions, with the files, commands, model and memory that you allow |
| Check        | Runs commands, and goes one way or the other on their result                            |
| Intersection | Claude chooses a path from your conditions, and asks when in doubt                      |
| Approval     | Waits for you                                                                           |
| Run workflow | Runs another workflow                                                                   |

**Settings**, next to the name of a workflow, holds what all its Claude steps follow: model, permissions, skills. A step can still choose otherwise.

Workflows and runs are kept in `~/.ai-node-factory`, on your machine only. Share a workflow by exporting its file. The commands of an imported one wait for you to accept them.

## Limits

- It works with Claude Code only, and needs its [mods](https://code.claude.com/docs/en/plugins/mods/overview): an organization can turn them off.
- A session does one run at a time. Open another session to do two at once.
- The path is enforced on what Claude does with its tools. The quality of the work inside a step is still up to Claude.
- An accepted command can write any file. When a step limits its files, each command is put to you first, except those that you listed.
- The page only answers on your machine, at an address made for the session.

## Working on it

[mise](https://mise.jdx.dev) brings the right versions of everything.

```sh
mise trust && mise install
mise run install   # packages, and the browser of the tests
mise run hooks     # once per clone: refuse commits on main
mise run check     # every check, as in CI
mise run trial     # a real Claude follows a path and draws ten workflows, on your account
```

To use the plugin as built from the source, run `mise run build:here`, then start Claude Code in a project with `claude --plugin-dir /path/to/ai-node-factory/plugin`.

Releases are made by [Release Please](https://github.com/googleapis/release-please). It keeps a pull request open with the next version and its changelog, worked out from the titles merged since the last one: `fix:` for a patch, `feat:` for a minor. Merging it publishes the version.

Dependabot updates the packages every week, and its pull requests merge by themselves once the checks pass. Those of the GitHub actions wait for a person. The `tools` workflow does the same for the tools in `mise.toml`, except that a person merges their major versions.

`mise tasks` lists the others. What the product does is written in `openspec/specs`, and every scenario there has its test.

## License

[MIT](LICENSE)
