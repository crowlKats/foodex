import { handler } from "./$templates.md.ts";

export const DOCS = `# Foodex Template Syntax Reference

## Overview
Recipe steps support a template syntax using \`{{ expression }}\` for dynamic ingredient amounts that scale automatically with recipe quantity changes. Steps also support standard Markdown formatting.

## Ingredient References
Each ingredient defined in a recipe has a **key** (e.g. \`flour\`, \`eggs\`, \`butter\`). Use the key inside \`{{ }}\` to reference it in step bodies.

### Full output (lowercase): \`{{ key }}\`
Renders the scaled amount + unit + name in lowercase.
Example: \`{{ flour }}\` → "200 g flour"
Use in mid-sentence: "Mix {{ flour }} with {{ eggs }}."

### Capitalized: \`{{ Key }}\`
Same as above but with capitalized name (for start of sentence).
Example: \`{{ Flour }}\` → "200 g Flour"

### Name only: \`{{ key.name }}\`
Renders just the ingredient name with no amount. Use when the amount is already shown in the sidebar or when referring to the ingredient without repeating the quantity.
Example: \`{{ flour.name }}\` → "flour"
Use: "Sift the {{ flour.name }} into a bowl."

### Amount only: \`{{ key.amount }}\`
Renders just the scaled numeric value. Useful for math or custom formatting.
Example: \`{{ flour.amount }}\` → "200"

All values scale automatically when the recipe quantity (servings, weight, volume, or tray dimensions) is changed.

### Tray dimensions: \`{{ tray }}\`
For recipes whose quantity type is tray dimensions, renders the current tray size as text.
Example: \`{{ tray }}\` → "20 x 30 cm" (or "20 x 30 x 5 cm" with a depth)
Use: "Line a {{ tray }} tray with parchment." It follows along when the reader retargets the tray size.
Text, not a number: it can't be used in math. Only meaningful in tray-dimension recipes.

## Arithmetic
Math operators work inside \`{{ }}\` expressions:
- \`+\` addition
- \`-\` subtraction
- \`*\` multiplication
- \`/\` division
- \`( )\` parentheses for grouping

Examples:
- \`{{ flour.amount / 2 }}\` → half the flour amount
- \`{{ flour.amount * 1.5 }}\` → 1.5x the flour
- \`{{ flour.amount + 50 }}\` → add 50
- \`{{ (flour.amount + sugar.amount) / 2 }}\` → average of two ingredients

### Scale factor: \`{{ ratio }}\`
The current scale factor (target quantity divided by the authored quantity); 1 when the recipe is shown as written. Use it for amounts that are not ingredient rows, like intermediate products: \`{{ round(50 * ratio) }} g of the browned butter\` stays correct when the recipe is scaled.

## Functions
- \`round(x)\`: round to nearest integer
- \`ceil(x)\`: round up
- \`floor(x)\`: round down
- \`min(a, b)\`: smaller of two values
- \`max(a, b)\`: larger of two values
- \`abs(x)\`: absolute value

Examples:
- \`{{ round(flour.amount / 3) }}\`
- \`{{ ceil(eggs.amount) }}\`
- \`{{ min(flour.amount, 500) }}\`

## Step References
Reference another step using \`@step(N)\` where N is the step number.
Example: \`@step(2)\` renders as a clickable link like "step 2 (Mix dry ingredients)" that scrolls to that step.
Use when a later step refers back to something produced earlier: "Take the mixture from @step(2) and fold in {{ butter }}."

If the recipe has sections (groups of steps), step numbers restart at 1 in each section. To reference a step inside a section, use \`@step(section-key.N)\`.
Example: \`@step(coating.2)\` renders as "Coating step 2 (Dip and roll)".
Plain \`@step(N)\` always refers to the Nth step counted globally across the whole recipe; useful when you want to reference a step in another section without naming it.
Either/or alternatives each count as a step here, in the order they are listed. The cook sees the picked path renumbered, and the links follow.

## Sub-recipe References
Link to other recipes using \`@recipe(slug)\` where slug is the URL-friendly recipe name.
Example: \`@recipe(pizza-dough)\` renders as a clickable link to that recipe.

## Dish References
Link to a dish ("any recipe that makes this") using \`@dish(slug)\`.
Example: \`@dish(pizza-dough)\` renders as a link to the dish page listing every recipe for it. Use this instead of \`@recipe()\` when any version of the dish will do.

## Tool References
Reference one of the recipe's attached tools using \`@tool(name)\` or \`@tool(name, settings)\`, where name matches an attached tool's name (case-insensitive).
The second argument gives the settings for THIS use, so a tool used at varying settings states each one where it happens: \`Cream the butter in the @tool(mixer, medium speed), then whip on @tool(mixer, high speed).\` renders each mention as a link with that use's settings in parentheses.
Without a second argument, the tool's default settings from the recipe's tool list (if any) are shown: with an "Oven" tool attached whose settings are "180 °C", \`Preheat the @tool(oven).\` renders as "Preheat the [oven] (180 °C)."
The typed name is used as the link label, so it can follow the sentence's casing. The tool must be listed under the recipe's tools; an unattached name is flagged as an error in the editor.

## Timers
Embed interactive countdown timers using \`@timer(duration)\`. Duration supports hours (\`h\`), minutes (\`m\`), and seconds (\`s\`), which can be combined.

Examples:
- \`@timer(15m)\`: 15 minute timer
- \`@timer(1h30m)\`: 1 hour 30 minutes
- \`@timer(30s)\`: 30 seconds
- \`@timer(2h)\`: 2 hours

Ranges are supported with a hyphen: \`@timer(4-6m)\` renders as "4-6 min" and counts down to the LOWER bound, so you check early; when it fires, the panel offers a one-tap "+2:00 more" extension up to the upper bound. A bare first number borrows the second's unit (\`4-6m\`); with compound durations spell out both sides (\`1h-1h30m\`). The first duration must be shorter than the second.

Timers render as inline buttons in the step text. Clicking a timer starts a live countdown in a floating panel. Multiple timers can run concurrently. When a timer finishes, an audio alarm repeats until dismissed, and a browser notification is shown (if permitted).

Use in step bodies: "Bake at 180°C for @timer(25m) until golden brown." or "Let the dough rest for @timer(1h)."

## Markdown
Step bodies support standard Markdown:
- \`**bold**\` for bold text
- \`*italic*\` for italic text
- \`- item\` for bullet lists
- \`1. item\` for numbered lists
- \`> quote\` for blockquotes

## Quantity Types
Recipes support four quantity types. Ingredient amounts scale proportionally:
- **Servings**: scale by ratio of target/base servings
- **Weight** (g/kg): scale by weight ratio (unit-aware: 1kg = 1000g)
- **Volume** (ml/l): scale by volume ratio (unit-aware: 1l = 1000ml)
- **Tray dimensions** (W x L x D cm): scale by volume ratio (width × length × depth)

## Unit Formatting
Amounts are shown as authored when the recipe isn't scaled. Counts, spoons and cups (pcs, slice, clove, tsp, tbsp, cup...) render as fractions: 1.5 → "1½".

Scaled amounts are rounded to something measurable, in steps that grow with the amount:
- Weight and volume: 73.4 g → "73 g", 412 g → "410 g", 988 ml → "1000 ml"
- Counts, spoons and cups: nearest common fraction when small, then halves, then whole numbers: 4.12 tbsp → "4 tbsp"

This applies to ingredient references and \`.amount\` math; results of \`round()\` and expressions using \`ratio\` are not rounded any further.
`;

export const handlers = handler({
  GET() {
    return new Response(DOCS, {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  },
});
