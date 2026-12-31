-- Alertes de la cloche : catégorie au-dessus de son budget, relevé à importer.
ALTER TYPE "NotificationType" ADD VALUE 'BUDGET_EXCEEDED';
ALTER TYPE "NotificationType" ADD VALUE 'IMPORT_REMINDER';
