import { assert, assertEquals } from "@std/assert";
import { formatAmount, formatScaledAmount } from "./format.ts";

Deno.test("formatAmount keeps authored amounts, with fractions for spoons", () => {
  assertEquals(formatAmount(988, "ml"), "988");
  assertEquals(formatAmount(1.5, "tbsp"), "1½");
  assertEquals(formatAmount(0.125, "tsp"), "⅛");
  assertEquals(formatAmount(4.2, "tbsp"), "4.2");
});

Deno.test("formatScaledAmount rounds by unit and magnitude", () => {
  const cases: [number, string, string][] = [
    [988, "ml", "1000"],
    [0.988, "l", "1"],
    [0.125, "l", "0.125"],
    [1.25, "dl", "1.25"],
    [988, "g", "990"],
    [412, "g", "410"],
    [73.4, "g", "73"],
    [7.3, "g", "7.5"],
    [1.34, "g", "1.3"],
    [0.25, "g", "0.25"],
    [0.001, "g", "0"],
    [1.2345, "kg", "1.23"],
    [4.12, "tbsp", "4"],
    [1.37, "tsp", "1⅓"],
    [0.96, "tsp", "1"],
    [12.3, "tbsp", "12"],
    [4.2, "cup", "4¼"],
    [1.06, "cup", "1"],
    [3.4, "", "3½"],
    [2.05, "can", "2"],
    [1.57, "cm", "1.57"],
    [2.13, "lb", "2.15"],
    [0, "g", "0"],
  ];
  for (const [n, unit, expected] of cases) {
    assertEquals(formatScaledAmount(n, unit), expected, `${n} ${unit}`);
  }
});

Deno.test("formatScaledAmount never decreases as the amount grows", () => {
  for (const unit of ["g", "ml", "oz", "fl oz", "lb"]) {
    let last = 0;
    for (let n = 0.01; n < 6000; n *= 1.003) {
      const v = Number(formatScaledAmount(n, unit));
      assert(v >= last, `${n} ${unit}: ${v} < ${last}`);
      last = v;
    }
  }
});
