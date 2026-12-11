-- ==============================================================================
-- SÄN STUDIO — Migration 0003: Separated Demo Seed Dataset (is_demo = TRUE)
-- Can be cleanly purged via: DELETE FROM ... WHERE is_demo = TRUE;
-- ==============================================================================

INSERT INTO branches (id, name_kk, name_ru, city, address_kk, address_ru, phone, whatsapp_number, instagram_handle, is_demo)
VALUES (
  '11111111-1111-4111-8111-111111111101',
  'SÄN Studio · Орталық филиал',
  'SÄN Studio · Центральный филиал',
  'Almaty',
  'Достық даңғылы, 108 (Admin Settings арқылы өзгертуге болады)',
  'пр. Достык, 108 (редактируется в Admin Settings)',
  '+7 (700) 000-00-00',
  '77000000000',
  '@san.depil.studio',
  TRUE
) ON CONFLICT DO NOTHING;

INSERT INTO service_categories (id, slug, name_kk, name_ru, description_kk, description_ru, image_url, sort_order)
VALUES
  ('22222222-2222-4222-8222-222222222201', 'sugaring', 'Шугаринг', 'Шугаринг', 'Табиғи қант пастасымен нәзік депиляция', 'Деликатная депиляция органической сахарной пастой', '/images/sugaring-treatment.webp', 1),
  ('22222222-2222-4222-8222-222222222202', 'wax', 'Балауыз депиляциясы', 'Восковая депиляция', 'Италиялық премиум полимерлі балауыз', 'Премиальный итальянский полимерный воск', '/images/waxing-treatment.webp', 2),
  ('22222222-2222-4222-8222-222222222203', 'laser', 'Лазерлік эпиляция', 'Лазерная эпиляция', 'Сапфирлі салқындатуы бар диодты лазер 808 нм', 'Диодный лазер 808 нм с сапфировым охлаждением', '/images/laser-treatment.webp', 3),
  ('22222222-2222-4222-8222-222222222204', 'skincare', 'Тері күтімі', 'Уход за кожей', 'Ішке өскен түктерге қарсы және ылғалдандыратын SPA-күтім', 'SPA-уход против вросших волос и глубокое восстановление', '/images/silk-botanical-care.webp', 4)
ON CONFLICT (slug) DO NOTHING;
