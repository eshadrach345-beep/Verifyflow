-- Retire the old Peakerr SMM catalogue. Keep historical orders and ledger rows intact.
UPDATE vf_smm_products
SET is_active = FALSE, updated_at = NOW()
WHERE provider = 'peakerr' AND is_active = TRUE;

DELETE FROM vf_supplier_funding_settings
WHERE provider = 'peakerr';
