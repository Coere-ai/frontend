import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CodeInput } from "./code-input";
import { codeInputReducer, digitsOf, initialCodeInput, isComplete, joinedCode, type CodeInputAction, type CodeInputState } from "./code-input-state";

const run = (actions: CodeInputAction[], from: CodeInputState = initialCodeInput()) => actions.reduce(codeInputReducer, from);
const typeAll = (code: string, from?: CodeInputState) => run([...code].map((text, index) => ({ type: "type", index, text }) as const), from);

describe("the code input's state", () => {
  it("moves to the next box as each digit is typed, and stops at the last", () => {
    const three = typeAll("418");
    assert.deepEqual(three.digits, ["4", "1", "8", "", "", ""]);
    assert.equal(three.focus, 3);
    assert.equal(typeAll("418207").focus, 5);
  });

  it("ignores anything that is not a digit", () => {
    const s = run([
      { type: "type", index: 0, text: "a" },
      { type: "type", index: 0, text: " " },
      { type: "paste", index: 0, text: "code" },
    ]);
    assert.deepEqual(s.digits, ["", "", "", "", "", ""]);
    assert.equal(s.submitSeq, 0);
  });

  it("takes the new digit when a phone keyboard leaves two in a filled box", () => {
    const s = run([{ type: "type", index: 0, text: "47" }], typeAll("4"));
    assert.equal(s.digits[0], "7");
    assert.equal(s.focus, 1);
  });

  it("clears a box with Backspace and moves back, and from an empty box clears the one before", () => {
    const filled = typeAll("41820");
    const once = run([{ type: "backspace", index: 4 }], filled);
    assert.deepEqual(once.digits, ["4", "1", "8", "2", "", ""]);
    assert.equal(once.focus, 3);
    const fromEmpty = run([{ type: "backspace", index: 4 }], once);
    assert.deepEqual(fromEmpty.digits, ["4", "1", "8", "", "", ""]);
    assert.equal(fromEmpty.focus, 3);
    assert.equal(run([{ type: "backspace", index: 0 }]).focus, 0);
  });

  it("moves with the arrows without changing a digit", () => {
    const s = run([{ type: "move", index: 1 }], typeAll("418"));
    assert.equal(s.focus, 1);
    assert.deepEqual(s.digits, ["4", "1", "8", "", "", ""]);
    assert.equal(run([{ type: "move", index: 9 }]).focus, 5);
  });

  it("fills every box from a pasted code, with spaces or a dash or not, whichever box it lands in", () => {
    for (const text of ["418207", "418 207", "418-207", " 4 1 8 2 0 7\n"]) {
      const s = run([{ type: "paste", index: 3, text }]);
      assert.deepEqual(s.digits, ["4", "1", "8", "2", "0", "7"], text);
      assert.equal(s.focus, 5);
    }
  });

  it("writes part of a code from the box it was pasted in", () => {
    assert.deepEqual(run([{ type: "paste", index: 2, text: "82" }]).digits, ["", "", "8", "2", "", ""]);
  });

  it("fills all six when the browser autofills the whole code into the first box", () => {
    const s = run([{ type: "type", index: 0, text: "418207" }]);
    assert.equal(joinedCode(s.digits), "418207");
    assert.equal(s.submitSeq, 1);
  });

  it("sends the form once, when the sixth digit lands", () => {
    const five = typeAll("41820");
    assert.equal(five.submitSeq, 0);
    const six = run([{ type: "type", index: 5, text: "7" }], five);
    assert.equal(six.submitSeq, 1);
    assert.equal(six.awaiting, true);
    // Typing over a digit of the whole code does not send it again.
    assert.equal(run([{ type: "type", index: 5, text: "3" }], six).submitSeq, 1);
  });

  it("cannot send twice while the form is checking the code", () => {
    const sent = run([{ type: "pending", pending: true, refused: false }], typeAll("418207"));
    const tried = run(
      [
        { type: "backspace", index: 5 },
        { type: "type", index: 5, text: "9" },
        { type: "paste", index: 0, text: "999999" },
      ],
      sent,
    );
    assert.deepEqual(tried.digits, sent.digits, "the boxes hold while checking");
    assert.equal(tried.submitSeq, 1);
  });

  it("clears the boxes on a refused code, focuses the first and shows the error until the person edits", () => {
    const sent = run([{ type: "pending", pending: true, refused: false }], typeAll("418207"));
    const refused = run([{ type: "pending", pending: false, refused: true }], sent);
    assert.deepEqual(refused.digits, ["", "", "", "", "", ""]);
    assert.equal(refused.focus, 0);
    assert.ok(refused.focusSeq > sent.focusSeq, "the focus moves");
    assert.equal(refused.refusedSeq, 1);
    assert.equal(refused.edited, false, "the error shows");
    assert.equal(run([{ type: "type", index: 0, text: "5" }], refused).edited, true, "and hides on the first edit");
    // The next whole code is sent again, once.
    assert.equal(typeAll("530912", refused).submitSeq, 2);
  });

  it("keeps the code when the answer is not a refusal of it", () => {
    const answered = run(
      [
        { type: "pending", pending: true, refused: false },
        { type: "pending", pending: false, refused: false },
      ],
      typeAll("4182"),
    );
    assert.deepEqual(answered.digits, ["4", "1", "8", "2", "", ""]);
    assert.equal(answered.refusedSeq, 0);
  });

  it("joins the digits for the hidden input, and knows a whole code", () => {
    assert.equal(joinedCode(typeAll("4182").digits), "4182");
    assert.equal(isComplete(typeAll("4182").digits), false);
    assert.equal(isComplete(typeAll("418207").digits), true);
    assert.equal(digitsOf("41-82 07"), "418207");
  });
});

describe("CodeInput", () => {
  const html = (props: Partial<Parameters<typeof CodeInput>[0]> = {}) => renderToStaticMarkup(createElement(CodeInput, { pending: false, ...props }));

  it("is a labelled group of six numeric boxes, with the one time code hint on the first only", () => {
    const out = html();
    assert.match(out, /role="group" aria-labelledby="code-label"/);
    assert.match(out, /id="code-label"[^>]*>Code from the email</);
    const boxes = out.match(/<input [^>]*aria-label="Digit \d of 6"[^>]*>/g) ?? [];
    assert.equal(boxes.length, 6);
    boxes.forEach((box, i) => {
      assert.match(box, new RegExp(`aria-label="Digit ${i + 1} of 6"`));
      assert.match(box, /inputMode="numeric"/);
      assert.doesNotMatch(box, /name=/, "the boxes are not sent themselves");
    });
    assert.match(boxes[0], /autoComplete="one-time-code"/);
    assert.match(boxes[0], /id="code"/);
    for (const box of boxes.slice(1)) assert.match(box, /autoComplete="off"/);
  });

  it("sends the joined code in one hidden input under the form's field name", () => {
    assert.match(html(), /<input type="hidden" name="code" value=""\/>/);
  });

  it("shows the error, ties it to the group and marks the boxes, inside a polite live region", () => {
    const out = html({ error: "That code is wrong. Check the email and try again." });
    assert.match(out, /aria-describedby="code-error"/);
    assert.match(out, /<div aria-live="polite"><p id="code-error"[^>]*>That code is wrong/);
    assert.equal((out.match(/aria-invalid="true"/g) ?? []).length, 6);
    assert.match(html(), /<div aria-live="polite"><\/div>/, "the live region stays when empty");
  });

  it("marks the group busy and holds the boxes while the form checks the code", () => {
    const out = html({ pending: true });
    assert.match(out, /aria-busy="true"/);
    assert.equal((out.match(/readOnly=""/g) ?? []).length, 6);
  });
});
