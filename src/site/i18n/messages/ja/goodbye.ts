import type { Messages } from "../types";

export const goodbye: Messages["goodbye"] = {
  metaTitle: "Coere をお試しいただきありがとうございました",
  metaDescription: "このブラウザから Coere が削除されました。",
  heading: "Coere をお試しいただきありがとうございました",
  lede: "このブラウザから Coere は削除されました。アカウントと coere.ai 上のメモリーのバックアップは、アカウントページで削除するまで残ります。",
  question: "削除した理由を教えてください",
  reasons: {
    did_not_use: "あまり使わなかった",
    not_working: "使っている AI でうまく動かなかった",
    privacy: "プライバシーが心配",
    slow: "ブラウザが遅くなった",
    switched: "ほかのものを使っている",
    other: "その他",
  },
  noteLabel: "ほかに伝えたいことはありますか",
  noteHint: "任意、300 文字まで",
  send: "送信",
  sending: "送信中",
  pickOne: "先に理由を選んでください。",
  thanks: "ありがとうございました。すべての回答を読んでいます。",
  again: "気が変わりましたか。",
  againLink: "Coere をもう一度インストールする。",
};
