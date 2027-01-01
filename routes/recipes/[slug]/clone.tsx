import { handler } from "./$clone.ts";
import { HttpError } from "fresh/errors";
import { uniqueSlug } from "../../../lib/slug.ts";
import { logAudit } from "../../../lib/audit.ts";

export const handlers = handler({
  async POST(ctx) {
    if (!ctx.state.user || !ctx.state.householdId) {
      return new Response(null, {
        status: 303,
        headers: { Location: ctx.state.user ? "/households" : "/auth/login" },
      });
    }

    const slug = ctx.params.slug;
    const recipeRes = await ctx.state.db.query(
      `SELECT * FROM recipes WHERE slug = $1`,
      [slug],
    );
    if (recipeRes.rows.length === 0) throw new HttpError(404);
    const recipe = recipeRes.rows[0];

    // Same gate as the view route: a private recipe belongs to its household.
    if (recipe.private && recipe.household_id !== ctx.state.householdId) {
      throw new HttpError(404);
    }

    const title = String(recipe.title);
    const newSlug = await uniqueSlug(ctx.state.db.query, title);

    // Track the original recipe: if the source is itself a fork, link to the root
    const forkedFromId = recipe.forked_from_id ?? recipe.id;

    // Clone recipe with fork attribution. dish_id/dish_manual are copied so a
    // manually-chosen dish survives the fork (the trigger trusts a provided
    // dish_id on insert).
    const newRecipeRes = await ctx.state.db.query(
      `INSERT INTO recipes (title, slug, description, quantity_type, quantity_value, quantity_unit, quantity_value2, quantity_value3, quantity_unit2, quantity_servings, prep_time, cook_time, rest_time, cover_image_id, difficulty, household_id, forked_from_id, source_type, source_name, source_url, output_ingredient_id, output_amount, output_unit, output_expires_days, dish_id, dish_manual)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26)
       RETURNING id`,
      [
        title,
        newSlug,
        recipe.description,
        recipe.quantity_type,
        recipe.quantity_value,
        recipe.quantity_unit,
        recipe.quantity_value2,
        recipe.quantity_value3,
        recipe.quantity_unit2,
        recipe.quantity_servings,
        recipe.prep_time,
        recipe.cook_time,
        recipe.rest_time,
        recipe.cover_image_id,
        recipe.difficulty,
        ctx.state.householdId,
        forkedFromId,
        recipe.source_type,
        recipe.source_name,
        recipe.source_url,
        recipe.output_ingredient_id,
        recipe.output_amount,
        recipe.output_unit,
        recipe.output_expires_days,
        recipe.dish_id,
        recipe.dish_manual,
      ],
    );
    const newRecipeId = newRecipeRes.rows[0].id;

    // Clone choices and options first: ingredients, sections and steps
    // point at options.
    const oldToNewOptionId = new Map<string, string>();
    const choicesRes = await ctx.state.db.query(
      `SELECT * FROM recipe_choices WHERE recipe_id = $1 ORDER BY sort_order, id`,
      [recipe.id],
    );
    for (const choice of choicesRes.rows) {
      const newChoiceRes = await ctx.state.db.query(
        `INSERT INTO recipe_choices (recipe_id, key, title, description, sort_order)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [
          newRecipeId,
          choice.key,
          choice.title,
          choice.description,
          choice.sort_order,
        ],
      );
      const optionsRes = await ctx.state.db.query(
        `SELECT * FROM recipe_choice_options WHERE choice_id = $1 ORDER BY sort_order, id`,
        [choice.id],
      );
      for (const opt of optionsRes.rows) {
        const newOptRes = await ctx.state.db.query(
          `INSERT INTO recipe_choice_options (choice_id, key, title, sort_order, is_default)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [
            newChoiceRes.rows[0].id,
            opt.key,
            opt.title,
            opt.sort_order,
            opt.is_default ?? false,
          ],
        );
        oldToNewOptionId.set(String(opt.id), String(newOptRes.rows[0].id));
      }
    }
    // Nested forks point at an option of another choice, known only now.
    for (const choice of choicesRes.rows) {
      const parent = choice.parent_option_id != null
        ? oldToNewOptionId.get(String(choice.parent_option_id))
        : undefined;
      if (!parent) continue;
      await ctx.state.db.query(
        `UPDATE recipe_choices SET parent_option_id = $1 WHERE recipe_id = $2 AND key = $3`,
        [parent, newRecipeId, choice.key],
      );
    }
    const newOptionId = (old: unknown) =>
      old != null ? oldToNewOptionId.get(String(old)) ?? null : null;

    // Clone ingredients
    const ingredientsRes = await ctx.state.db.query(
      `SELECT * FROM recipe_ingredients WHERE recipe_id = $1 ORDER BY sort_order, id`,
      [recipe.id],
    );
    for (const ing of ingredientsRes.rows) {
      await ctx.state.db.query(
        `INSERT INTO recipe_ingredients (recipe_id, ingredient_id, key, name, amount, unit, note, intermediate, option_id, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          newRecipeId,
          ing.ingredient_id,
          ing.key,
          ing.name,
          ing.amount,
          ing.unit,
          ing.note,
          ing.intermediate ?? false,
          newOptionId(ing.option_id),
          ing.sort_order,
        ],
      );
    }

    // Clone tools
    const toolsRes = await ctx.state.db.query(
      `SELECT * FROM recipe_tools WHERE recipe_id = $1 ORDER BY sort_order, id`,
      [recipe.id],
    );
    for (const tool of toolsRes.rows) {
      await ctx.state.db.query(
        `INSERT INTO recipe_tools (recipe_id, tool_id, settings, sort_order)
         VALUES ($1, $2, $3, $4)`,
        [
          newRecipeId,
          tool.tool_id,
          tool.settings,
          tool.sort_order,
        ],
      );
    }

    // Clone sections (insert before steps so we can remap section_id)
    const sectionsRes = await ctx.state.db.query(
      `SELECT * FROM recipe_step_sections WHERE recipe_id = $1 ORDER BY sort_order, id`,
      [recipe.id],
    );
    const oldToNewSectionId = new Map<string, string>();
    for (const sec of sectionsRes.rows) {
      const newSecRes = await ctx.state.db.query(
        `INSERT INTO recipe_step_sections (recipe_id, key, title, sort_order, option_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [
          newRecipeId,
          sec.key,
          sec.title,
          sec.sort_order,
          newOptionId(sec.option_id),
        ],
      );
      oldToNewSectionId.set(String(sec.id), String(newSecRes.rows[0].id));
    }

    // Clone section-to-section deps
    const secDepsRes = await ctx.state.db.query(
      `SELECT sd.section_id, sd.depends_on
       FROM recipe_section_deps sd
       JOIN recipe_step_sections s ON s.id = sd.section_id
       WHERE s.recipe_id = $1`,
      [recipe.id],
    );
    for (const dep of secDepsRes.rows) {
      const newSecId = oldToNewSectionId.get(String(dep.section_id));
      const newDepId = oldToNewSectionId.get(String(dep.depends_on));
      if (newSecId && newDepId) {
        await ctx.state.db.query(
          `INSERT INTO recipe_section_deps (section_id, depends_on) VALUES ($1, $2)`,
          [newSecId, newDepId],
        );
      }
    }

    // Clone steps and their media
    const stepsRes = await ctx.state.db.query(
      `SELECT * FROM recipe_steps WHERE recipe_id = $1 ORDER BY sort_order, id`,
      [recipe.id],
    );
    const oldToNewStepId = new Map<string, string>();
    for (const step of stepsRes.rows) {
      const newSectionId = step.section_id != null
        ? oldToNewSectionId.get(String(step.section_id)) ?? null
        : null;
      const newStepRes = await ctx.state.db.query(
        `INSERT INTO recipe_steps (recipe_id, title, body, sort_order, section_id, option_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          newRecipeId,
          step.title,
          step.body,
          step.sort_order,
          newSectionId,
          newOptionId(step.option_id),
        ],
      );
      const newStepId = newStepRes.rows[0].id;
      oldToNewStepId.set(String(step.id), String(newStepId));

      const mediaRes = await ctx.state.db.query(
        `SELECT * FROM recipe_step_media WHERE step_id = $1 ORDER BY sort_order`,
        [step.id],
      );
      for (const media of mediaRes.rows) {
        await ctx.state.db.query(
          `INSERT INTO recipe_step_media (step_id, media_id, sort_order)
           VALUES ($1, $2, $3)`,
          [newStepId, media.media_id, media.sort_order],
        );
      }
    }

    // Clone step dependencies
    const depsRes = await ctx.state.db.query(
      `SELECT sd.step_id, sd.depends_on
       FROM recipe_step_deps sd
       JOIN recipe_steps rs ON rs.id = sd.step_id
       WHERE rs.recipe_id = $1`,
      [recipe.id],
    );
    for (const dep of depsRes.rows) {
      const newStepId = oldToNewStepId.get(String(dep.step_id));
      const newDepId = oldToNewStepId.get(String(dep.depends_on));
      if (newStepId && newDepId) {
        await ctx.state.db.query(
          `INSERT INTO recipe_step_deps (step_id, depends_on) VALUES ($1, $2)`,
          [newStepId, newDepId],
        );
      }
    }

    // Clone references
    const refsRes = await ctx.state.db.query(
      `SELECT * FROM recipe_references WHERE recipe_id = $1 ORDER BY sort_order, id`,
      [recipe.id],
    );
    for (const ref of refsRes.rows) {
      await ctx.state.db.query(
        `INSERT INTO recipe_references (recipe_id, referenced_recipe_id, sort_order)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [newRecipeId, ref.referenced_recipe_id, ref.sort_order],
      );
    }

    // Clone tags
    const tagsRes = await ctx.state.db.query(
      `SELECT * FROM recipe_tags WHERE recipe_id = $1`,
      [recipe.id],
    );
    for (const tag of tagsRes.rows) {
      await ctx.state.db.query(
        `INSERT INTO recipe_tags (recipe_id, tag_type, tag_value)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [newRecipeId, tag.tag_type, tag.tag_value],
      );
    }

    await logAudit(ctx.state.db.query, ctx.state.user, {
      action: "recipe.clone",
      targetType: "recipe",
      targetId: String(newRecipeId),
      targetLabel: title,
      detail: `slug ${newSlug}, forked from ${slug}`,
      householdId: ctx.state.householdId,
    });

    return new Response(null, {
      status: 303,
      headers: { Location: `/recipes/${newSlug}/edit` },
    });
  },
});
