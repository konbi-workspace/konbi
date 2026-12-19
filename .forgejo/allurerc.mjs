// Le rapport des tests (job « rapport » de tests-complets.yml).
export default {
  name: "Tests konbi",
  output: "./rapport",
  historyPath: "./history.jsonl",
  appendHistory: true,
  plugins: { awesome: { options: { reportLanguage: "fr", groupBy: ["suite"] } } },
};
