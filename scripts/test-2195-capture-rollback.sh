#!/usr/bin/env bash
# Run under the DB then test lock outside isolated CI. The generated proof is
# one transaction and never leaves changes in the shared database.
set -euo pipefail
cd "$(dirname "$0")/.."
test_file="supabase/tests/2195_capture_rollback.generated.test.sql"
trap 'rm -f "$test_file"' EXIT
python3 - "$test_file" <<'PY'
from pathlib import Path
import re
import sys

def reference(path, name, alias, args):
    source = Path(path).read_text()
    match = re.search(r'create(?: or replace)? function public\.' + name + r'\([\s\S]*?\nend \$\$;', source, re.I)
    if match is None:
        raise SystemExit('missing predecessor function: ' + name)
    definition = match.group().replace('public.' + name + '(', 'public.' + alias + '(', 1)
    return (definition + '\nrevoke all on function public.' + alias + '(' + args + ') from public, anon;\n'
            + 'grant execute on function public.' + alias + '(' + args + ') to authenticated;\n')

refs = reference('supabase/migrations/0858_record_only_journal.sql', 'undo_captured_purchase',
                 'p0_proof_undo_reference', 'uuid,text,boolean')
# 2690 appends pg_temp to the path of the function 0866 renames to unlink_erp_purchase_document_unchecked, and its down
# renames that function back, so the restored function carries the 0372 body with that one trailing token added.
refs += reference('supabase/migrations/0372_procurement_link_integrity.sql', 'unlink_erp_purchase_document',
                  'p0_proof_unlink_reference', 'uuid').replace('set search_path = public, pg_catalog as', 'set search_path = public, pg_catalog, pg_temp as', 1)
# The forward state is 0866 plus the migrations stacked on it; the down state undoes them newest first. 1209 later
# guards three of the catalog's read RPCs and 1530 guards unlink_erp_purchase_document; neither rollback strips a body,
# so the proof asserts those guards at the peeled head and compares those four entries against their own level body
# (head minus that one line); everything else is verbatim.
ups = ['0866_erp_purchase_capture.sql', '0873_capture_revision_fingerprint.sql', '0874_capture_feed_currency.sql']
downs = ['0874_capture_feed_currency_down.sql', '0873_capture_revision_fingerprint_down.sql', '0866_erp_purchase_capture_down.sql']
up_sql = '\n'.join(Path('supabase/migrations/' + name).read_text() for name in ups)
down_sql = '\n'.join(Path('supabase/migrations/rollback/' + name).read_text() for name in downs)
partial_down_sql = '\n'.join(Path('supabase/migrations/rollback/' + name).read_text() for name in downs[:-1])
for name, alias, args in [('purchase_capture_source_page', 'p0_proof_source_page_reference', 'uuid,uuid,integer'),
                          ('purchase_capture_feed_health', 'p0_proof_health_reference', ''),
                          ('record_capture_feed_completion', 'p0_proof_completion_reference', 'uuid,uuid,text,timestamptz,uuid')]:
    refs += reference('supabase/migrations/0866_erp_purchase_capture.sql', name, alias, args)
text = Path('scripts/2195-capture-rollback.test.sql').read_text()
# Peel the newer migrations in the proof's transaction before snapshotting 0866: 3174 first (it adds two arguments to the
# ledger page), then 3080 (it restates the capture fence), then 0903, then 0882, then 0868.
down_3174 = Path('supabase/migrations/rollback/3174_capture_ledger_reads_down.sql').read_text()
down_3080 = Path('supabase/migrations/rollback/3080_capture_fence_reads_org_directly_down.sql').read_text()
down_0903 = Path('supabase/migrations/rollback/0903_capture_order_family_down.sql').read_text()
down_0882 = Path('supabase/migrations/rollback/0882_capture_invoice_assignment_down.sql').read_text()
down_0868 = Path('supabase/migrations/rollback/0868_captured_invoice_payment_down.sql').read_text()
text = text.replace('begin;\n', 'begin;\n' + down_3174 + '\n' + down_3080 + '\n' + down_0903 + '\n' + down_0882 + '\n' + down_0868 + '\n', 1)
for marker, value, expected in [
    ('-- @REFS@', refs, 1),
    ('-- @PARTIAL_DOWN@', partial_down_sql, 1),
    ('-- @UP@', up_sql, 2),
    ('-- @DOWN@', down_sql, 3),
]:
    if text.count(marker) != expected:
        raise SystemExit('unexpected marker count: ' + marker)
    text = text.replace(marker, value)
# The down files refuse at once when anything holds their tables. In this proof the holder is PostgreSQL's own table cleanup
# after the big test run, so wait for it, at most a minute.
text, waits = re.subn(r'(?im)^(lock table .*?) nowait;', r'\1;', text)
if not waits:
    raise SystemExit('no lock statement found')
text = text.replace('begin;\n', "begin;\nset local lock_timeout = '60s';\n", 1)
Path(sys.argv[1]).write_text(text)
PY
supabase test db "$test_file"
