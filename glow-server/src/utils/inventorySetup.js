// Installs the stock ledger trigger and records the opening balance (idempotent).
// Called on server start (src/index.js) and by scripts/inventory-setup.js.
//
// The trigger on "Product" and "ProductVariant" writes every quantity change into
// "StockMovements" (signed delta + balance after). App code tags a change with
// set_config('inv.ctx', json, true) inside its transaction (utils/stockContext.js);
// untagged changes are still logged (as MANUAL_EDIT), so the ledger cannot drift.
// If the ledger is empty, today's stock is recorded as the OPENING balance in the
// same transaction, with the stock tables locked, so no sale is counted twice or missed.

function schemaName() {
  const url = process.env.DATABASE_URL || "";
  const schema = (url.match(/[?&]schema=([^&]+)/) || [])[1] || "public";
  if (!/^[A-Za-z0-9_]+$/.test(schema)) throw new Error(`Unexpected schema name: ${schema}`);
  return schema;
}

function functionSql(S) {
  return `
CREATE OR REPLACE FUNCTION ${S}.inv_log_stock_change() RETURNS trigger
LANGUAGE plpgsql AS $fn$
DECLARE
  ctx jsonb;
  raw text;
  delta integer;
  bal integer;
  pid integer;
  vid integer;
  mtype text;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      delta := COALESCE(NEW.quantity, 0);
      bal := COALESCE(NEW.quantity, 0);
    ELSIF TG_OP = 'UPDATE' THEN
      delta := COALESCE(NEW.quantity, 0) - COALESCE(OLD.quantity, 0);
      bal := COALESCE(NEW.quantity, 0);
    ELSE
      delta := -COALESCE(OLD.quantity, 0);
      bal := 0;
    END IF;

    IF delta <> 0 THEN
      IF TG_TABLE_NAME = 'ProductVariant' THEN
        IF TG_OP = 'DELETE' THEN pid := OLD."productId"; vid := OLD.id;
        ELSE pid := NEW."productId"; vid := NEW.id; END IF;
      ELSE
        IF TG_OP = 'DELETE' THEN pid := OLD.id; ELSE pid := NEW.id; END IF;
        vid := NULL;
      END IF;

      raw := current_setting('inv.ctx', true);
      IF raw IS NOT NULL AND raw <> '' THEN
        BEGIN
          ctx := raw::jsonb;
        EXCEPTION WHEN others THEN
          ctx := NULL;
        END;
      END IF;

      IF TG_OP = 'DELETE' THEN
        mtype := 'REMOVED';
      ELSE
        mtype := COALESCE(ctx->>'type', CASE WHEN TG_OP = 'INSERT' THEN 'OPENING' ELSE 'MANUAL_EDIT' END);
      END IF;

      EXECUTE format(
        'INSERT INTO %I."StockMovements" ("productId","productVariantId","quantity","balanceAfter","type","refType","refId","refLabel","note","createdBy","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(now() AT TIME ZONE ''UTC''))',
        TG_TABLE_SCHEMA)
      USING pid, vid, delta, bal, mtype, ctx->>'refType', NULLIF(ctx->>'refId', '')::integer,
            ctx->>'refLabel', ctx->>'note', ctx->>'by';
    END IF;
  EXCEPTION WHEN others THEN
    -- logging must never block a sale or a stock edit
    RAISE WARNING 'inv_log_stock_change skipped: %', SQLERRM;
  END;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$fn$`;
}

async function ensureInventoryLedger(prisma) {
  const schema = schemaName();
  const S = `"${schema}"`;
  // Tables are created by `prisma db push`; skip quietly until they exist
  const [{ ok }] = await prisma.$queryRawUnsafe(
    `SELECT to_regclass('${S}."StockMovements"') IS NOT NULL AS ok`
  );
  if (!ok) return { schema, skipped: true };

  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(functionSql(S));
    const existing = await tx.$queryRawUnsafe(
      `SELECT c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE t.tgname = 'inv_stock_log' AND n.nspname = $1`, schema
    );
    const have = new Set(existing.map((r) => r.relname));
    const [{ n }] = await tx.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM ${S}."StockMovements"`);
    if (have.size === 2 && n > 0) return { schema, installed: false, opening: 0 };

    await tx.$executeRawUnsafe(`LOCK TABLE ${S}."Product", ${S}."ProductVariant" IN SHARE ROW EXCLUSIVE MODE`);
    for (const table of ["Product", "ProductVariant"]) {
      if (have.has(table)) continue;
      await tx.$executeRawUnsafe(
        `CREATE TRIGGER inv_stock_log AFTER INSERT OR DELETE OR UPDATE OF quantity ON ${S}."${table}" FOR EACH ROW EXECUTE FUNCTION ${S}.inv_log_stock_change()`
      );
    }
    let opening = 0;
    if (n === 0) {
      opening += await tx.$executeRawUnsafe(`
        INSERT INTO ${S}."StockMovements" ("productId","productVariantId","quantity","balanceAfter","type","refLabel","createdBy","createdAt")
        SELECT id, NULL, quantity, quantity, 'OPENING', 'Opening stock', 'System', (now() AT TIME ZONE 'UTC')
        FROM ${S}."Product" WHERE quantity <> 0`);
      opening += await tx.$executeRawUnsafe(`
        INSERT INTO ${S}."StockMovements" ("productId","productVariantId","quantity","balanceAfter","type","refLabel","createdBy","createdAt")
        SELECT "productId", id, quantity, quantity, 'OPENING', 'Opening stock', 'System', (now() AT TIME ZONE 'UTC')
        FROM ${S}."ProductVariant" WHERE quantity <> 0`);
    }
    return { schema, installed: true, opening };
  }, { maxWait: 20000, timeout: 60000 });
}

module.exports = { ensureInventoryLedger, schemaName };
