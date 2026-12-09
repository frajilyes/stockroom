CREATE TYPE "site_kind" AS ENUM ('STORE', 'OUTLET', 'GODOWN');

CREATE TYPE "staff_role" AS ENUM ('ADMINISTRATOR', 'GODOWN_INCHARGE', 'MERCHANDISER', 'STORE_MANAGER', 'STORE_STAFF', 'VIEWER');

CREATE TYPE "wear_segment" AS ENUM ('ETHNIC', 'CASUAL');

CREATE TYPE "size_kind" AS ENUM ('LETTER', 'NUMERIC', 'FREE');

CREATE TYPE "movement_kind" AS ENUM ('OPENING', 'RECEIPT', 'TRANSFER_OUT', 'TRANSFER_IN', 'SOLD', 'COUNT_ADJUSTMENT', 'CORRECTION');

CREATE TYPE "adjustment_reason" AS ENUM ('DAMAGED', 'STAINED', 'THEFT_SUSPECTED', 'MISCOUNT', 'FOUND', 'SAMPLE', 'OTHER');

CREATE TYPE "purchase_order_status" AS ENUM ('DRAFT', 'SENT', 'PART_RECEIVED', 'CLOSED', 'CANCELLED');

CREATE TYPE "document_status" AS ENUM ('DRAFT', 'VALIDATED', 'CANCELLED');

CREATE TYPE "transfer_status" AS ENUM ('DRAFT', 'IN_TRANSIT', 'RECEIVED', 'CLOSED', 'CANCELLED');

CREATE TYPE "count_status" AS ENUM ('OPEN', 'SUBMITTED', 'APPROVED', 'REJECTED');

CREATE TYPE "hold_status" AS ENUM ('ACTIVE', 'COLLECTED', 'RELEASED', 'CANCELLED');

CREATE TYPE "import_kind" AS ENUM ('STYLES_AND_OPENING_STOCK');

CREATE TYPE "import_status" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

CREATE TYPE "import_outcome" AS ENUM ('LOADED', 'FIXED', 'SKIPPED');

CREATE TABLE "company" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "site" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "site_kind" NOT NULL DEFAULT 'STORE',
    "city" TEXT NOT NULL DEFAULT 'Indore',
    "address" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "rack" (
    "id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "rack_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app_user" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT,
    "role" "staff_role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_site" (
    "user_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,

    CONSTRAINT "user_site_pkey" PRIMARY KEY ("user_id","site_id")
);

CREATE TABLE "category" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "segment" "wear_segment" NOT NULL,
    "ageing_days" INTEGER NOT NULL DEFAULT 90,

    CONSTRAINT "category_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "season" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "season_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "color" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hex" VARCHAR(7),

    CONSTRAINT "color_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "size" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" "size_kind" NOT NULL DEFAULT 'LETTER',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "size_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "style" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" UUID NOT NULL,
    "fabric" TEXT,
    "supplier_id" UUID,
    "season_id" UUID,
    "is_discontinued" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "style_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "style_color" (
    "id" UUID NOT NULL,
    "style_id" UUID NOT NULL,
    "color_id" UUID NOT NULL,
    "mrp" DECIMAL(12,2),
    "first_receipt_at" TIMESTAMPTZ(3),

    CONSTRAINT "style_color_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sku" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "style_color_id" UUID NOT NULL,
    "size_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "barcode" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sku_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "set_definition" (
    "id" UUID NOT NULL,
    "style_color_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "set_definition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "set_ratio_line" (
    "id" UUID NOT NULL,
    "set_definition_id" UUID NOT NULL,
    "size_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "set_ratio_line_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_movement" (
    "id" BIGSERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sku_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "kind" "movement_kind" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "reason" "adjustment_reason",
    "document_ref" TEXT,
    "reverses_id" BIGINT,
    "note" TEXT,
    "recorded_by_id" UUID,
    "recorded_by_db" TEXT NOT NULL DEFAULT CURRENT_USER,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "purchase_order" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "status" "purchase_order_status" NOT NULL DEFAULT 'DRAFT',
    "ordered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "note" TEXT,

    CONSTRAINT "purchase_order_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "purchase_order_line" (
    "id" UUID NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "sku_id" UUID NOT NULL,
    "quantity_ordered" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "purchase_order_line_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "receipt" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "purchase_order_id" UUID,
    "site_id" UUID NOT NULL,
    "challan_no" TEXT,
    "season_id" UUID,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validated_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "note" TEXT,

    CONSTRAINT "receipt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "receipt_line" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "sku_id" UUID NOT NULL,
    "purchase_order_line_id" UUID,
    "quantity_received" DECIMAL(14,3) NOT NULL,
    "sets_received" INTEGER,

    CONSTRAINT "receipt_line_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "transfer" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "from_site_id" UUID NOT NULL,
    "to_site_id" UUID NOT NULL,
    "status" "transfer_status" NOT NULL DEFAULT 'DRAFT',
    "vehicle_no" TEXT,
    "dispatched_at" TIMESTAMPTZ(3),
    "received_at" TIMESTAMPTZ(3),
    "shortfall_note" TEXT,
    "created_by_id" UUID,
    "note" TEXT,

    CONSTRAINT "transfer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "transfer_line" (
    "id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "sku_id" UUID NOT NULL,
    "quantity_sent" DECIMAL(14,3) NOT NULL,
    "quantity_received" DECIMAL(14,3),
    "sets_sent" INTEGER,

    CONSTRAINT "transfer_line_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_count" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "site_id" UUID NOT NULL,
    "rack_id" UUID,
    "status" "count_status" NOT NULL DEFAULT 'OPEN',
    "counted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "approved_by_id" UUID,
    "note" TEXT,

    CONSTRAINT "stock_count_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_count_line" (
    "id" UUID NOT NULL,
    "stock_count_id" UUID NOT NULL,
    "sku_id" UUID NOT NULL,
    "counted_quantity" DECIMAL(14,3) NOT NULL,
    "system_quantity" DECIMAL(14,3),
    "reason" "adjustment_reason",
    "note" TEXT,

    CONSTRAINT "stock_count_line_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hold" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sku_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "customer_name" TEXT NOT NULL,
    "customer_phone" TEXT NOT NULL,
    "status" "hold_status" NOT NULL DEFAULT 'ACTIVE',
    "placed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "extended_at" TIMESTAMPTZ(3),
    "released_at" TIMESTAMPTZ(3),
    "placed_by_id" UUID,

    CONSTRAINT "hold_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "import_batch" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" "import_kind" NOT NULL DEFAULT 'STYLES_AND_OPENING_STOCK',
    "status" "import_status" NOT NULL DEFAULT 'RUNNING',
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT,
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "loaded_count" INTEGER NOT NULL DEFAULT 0,
    "fixed_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "summary" JSONB,

    CONSTRAINT "import_batch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "import_row" (
    "id" UUID NOT NULL,
    "import_batch_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "outcome" "import_outcome" NOT NULL,
    "sku_id" UUID,
    "messages" TEXT[],
    "raw" JSONB NOT NULL,

    CONSTRAINT "import_row_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "company_code_key" ON "company"("code");

CREATE INDEX "site_company_id_kind_idx" ON "site"("company_id", "kind");

CREATE UNIQUE INDEX "site_company_id_code_key" ON "site"("company_id", "code");

CREATE UNIQUE INDEX "rack_site_id_code_key" ON "rack"("site_id", "code");

CREATE INDEX "app_user_company_id_role_idx" ON "app_user"("company_id", "role");

CREATE UNIQUE INDEX "app_user_company_id_email_key" ON "app_user"("company_id", "email");

CREATE UNIQUE INDEX "category_company_id_code_key" ON "category"("company_id", "code");

CREATE UNIQUE INDEX "season_company_id_code_key" ON "season"("company_id", "code");

CREATE UNIQUE INDEX "supplier_company_id_code_key" ON "supplier"("company_id", "code");

CREATE UNIQUE INDEX "color_company_id_code_key" ON "color"("company_id", "code");

CREATE UNIQUE INDEX "size_company_id_code_key" ON "size"("company_id", "code");

CREATE INDEX "style_company_id_category_id_idx" ON "style"("company_id", "category_id");

CREATE INDEX "style_company_id_season_id_idx" ON "style"("company_id", "season_id");

CREATE UNIQUE INDEX "style_company_id_code_key" ON "style"("company_id", "code");

CREATE INDEX "style_color_color_id_idx" ON "style_color"("color_id");

CREATE UNIQUE INDEX "style_color_style_id_color_id_key" ON "style_color"("style_id", "color_id");

CREATE INDEX "sku_company_id_idx" ON "sku"("company_id");

CREATE UNIQUE INDEX "sku_style_color_id_size_id_key" ON "sku"("style_color_id", "size_id");

CREATE UNIQUE INDEX "sku_company_id_code_key" ON "sku"("company_id", "code");

CREATE UNIQUE INDEX "set_definition_style_color_id_code_key" ON "set_definition"("style_color_id", "code");

CREATE UNIQUE INDEX "set_ratio_line_set_definition_id_size_id_key" ON "set_ratio_line"("set_definition_id", "size_id");

CREATE UNIQUE INDEX "stock_movement_reverses_id_key" ON "stock_movement"("reverses_id");

CREATE INDEX "stock_movement_sku_id_site_id_occurred_at_idx" ON "stock_movement"("sku_id", "site_id", "occurred_at");

CREATE INDEX "stock_movement_company_id_occurred_at_idx" ON "stock_movement"("company_id", "occurred_at" DESC);

CREATE INDEX "stock_movement_site_id_idx" ON "stock_movement"("site_id");

CREATE INDEX "stock_movement_document_ref_idx" ON "stock_movement"("document_ref");

CREATE INDEX "purchase_order_company_id_status_idx" ON "purchase_order"("company_id", "status");

CREATE UNIQUE INDEX "purchase_order_company_id_reference_key" ON "purchase_order"("company_id", "reference");

CREATE UNIQUE INDEX "purchase_order_line_purchase_order_id_sku_id_key" ON "purchase_order_line"("purchase_order_id", "sku_id");

CREATE INDEX "receipt_company_id_status_idx" ON "receipt"("company_id", "status");

CREATE UNIQUE INDEX "receipt_company_id_reference_key" ON "receipt"("company_id", "reference");

CREATE UNIQUE INDEX "receipt_line_receipt_id_sku_id_key" ON "receipt_line"("receipt_id", "sku_id");

CREATE INDEX "transfer_company_id_status_idx" ON "transfer"("company_id", "status");

CREATE UNIQUE INDEX "transfer_company_id_reference_key" ON "transfer"("company_id", "reference");

CREATE UNIQUE INDEX "transfer_line_transfer_id_sku_id_key" ON "transfer_line"("transfer_id", "sku_id");

CREATE INDEX "stock_count_company_id_status_idx" ON "stock_count"("company_id", "status");

CREATE UNIQUE INDEX "stock_count_company_id_reference_key" ON "stock_count"("company_id", "reference");

CREATE UNIQUE INDEX "stock_count_line_stock_count_id_sku_id_key" ON "stock_count_line"("stock_count_id", "sku_id");

CREATE INDEX "hold_company_id_status_expires_at_idx" ON "hold"("company_id", "status", "expires_at");

CREATE INDEX "hold_sku_id_site_id_status_idx" ON "hold"("sku_id", "site_id", "status");

CREATE INDEX "import_batch_company_id_status_idx" ON "import_batch"("company_id", "status");

CREATE INDEX "import_row_import_batch_id_outcome_idx" ON "import_row"("import_batch_id", "outcome");

CREATE UNIQUE INDEX "import_row_import_batch_id_row_number_key" ON "import_row"("import_batch_id", "row_number");

ALTER TABLE "site" ADD CONSTRAINT "site_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "rack" ADD CONSTRAINT "rack_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "app_user" ADD CONSTRAINT "app_user_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "user_site" ADD CONSTRAINT "user_site_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "user_site" ADD CONSTRAINT "user_site_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "category" ADD CONSTRAINT "category_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "season" ADD CONSTRAINT "season_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "supplier" ADD CONSTRAINT "supplier_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "color" ADD CONSTRAINT "color_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "size" ADD CONSTRAINT "size_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "style" ADD CONSTRAINT "style_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "style" ADD CONSTRAINT "style_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "style" ADD CONSTRAINT "style_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "style" ADD CONSTRAINT "style_season_id_fkey" FOREIGN KEY ("season_id") REFERENCES "season"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "style_color" ADD CONSTRAINT "style_color_style_id_fkey" FOREIGN KEY ("style_id") REFERENCES "style"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "style_color" ADD CONSTRAINT "style_color_color_id_fkey" FOREIGN KEY ("color_id") REFERENCES "color"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sku" ADD CONSTRAINT "sku_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sku" ADD CONSTRAINT "sku_style_color_id_fkey" FOREIGN KEY ("style_color_id") REFERENCES "style_color"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sku" ADD CONSTRAINT "sku_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "size"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "set_definition" ADD CONSTRAINT "set_definition_style_color_id_fkey" FOREIGN KEY ("style_color_id") REFERENCES "style_color"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "set_ratio_line" ADD CONSTRAINT "set_ratio_line_set_definition_id_fkey" FOREIGN KEY ("set_definition_id") REFERENCES "set_definition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "set_ratio_line" ADD CONSTRAINT "set_ratio_line_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "size"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "stock_movement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "receipt" ADD CONSTRAINT "receipt_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "receipt" ADD CONSTRAINT "receipt_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "receipt" ADD CONSTRAINT "receipt_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_purchase_order_line_id_fkey" FOREIGN KEY ("purchase_order_line_id") REFERENCES "purchase_order_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "transfer" ADD CONSTRAINT "transfer_from_site_id_fkey" FOREIGN KEY ("from_site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "transfer" ADD CONSTRAINT "transfer_to_site_id_fkey" FOREIGN KEY ("to_site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "transfer" ADD CONSTRAINT "transfer_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "transfer_line" ADD CONSTRAINT "transfer_line_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "transfer_line" ADD CONSTRAINT "transfer_line_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_count" ADD CONSTRAINT "stock_count_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_count" ADD CONSTRAINT "stock_count_rack_id_fkey" FOREIGN KEY ("rack_id") REFERENCES "rack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "stock_count" ADD CONSTRAINT "stock_count_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "stock_count" ADD CONSTRAINT "stock_count_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "stock_count_line" ADD CONSTRAINT "stock_count_line_stock_count_id_fkey" FOREIGN KEY ("stock_count_id") REFERENCES "stock_count"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "stock_count_line" ADD CONSTRAINT "stock_count_line_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hold" ADD CONSTRAINT "hold_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hold" ADD CONSTRAINT "hold_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hold" ADD CONSTRAINT "hold_placed_by_id_fkey" FOREIGN KEY ("placed_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "import_row" ADD CONSTRAINT "import_row_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "import_batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "import_row" ADD CONSTRAINT "import_row_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "sku"("id") ON DELETE SET NULL ON UPDATE CASCADE;
