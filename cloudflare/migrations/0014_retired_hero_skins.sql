-- cloudflare/migrations/0014_retired_hero_skins.sql — 0014 Retired Hero Skins SQL.

UPDATE mkt SET k = 'ql_sf1', item_json = json_set(item_json, '$.k', 'ql_sf1') WHERE k = 'yu_sf1';
UPDATE mkt SET k = 'xw_sf1', item_json = json_set(item_json, '$.k', 'xw_sf1') WHERE k = 'pl_sf1';
UPDATE mkt SET k = 'ql_ic1', item_json = json_set(item_json, '$.k', 'ql_ic1') WHERE k = 'yu_ic1';
UPDATE mkt SET k = 'xw_ic1', item_json = json_set(item_json, '$.k', 'xw_ic1') WHERE k = 'pl_ic1';
UPDATE mkt SET k = 'ql_ic3', item_json = json_set(item_json, '$.k', 'ql_ic3') WHERE k = 'yu_ic3';
UPDATE mkt SET k = 'ql_ic4', item_json = json_set(item_json, '$.k', 'ql_ic4') WHERE k = 'yu_ic4';
UPDATE mkt SET k = 'xw_st1', item_json = json_set(item_json, '$.k', 'xw_st1') WHERE k = 'pl_st1';
UPDATE mkt SET k = 'xw_st2', item_json = json_set(item_json, '$.k', 'xw_st2') WHERE k = 'pl_st2';
UPDATE mkt SET k = 'xw_st3', item_json = json_set(item_json, '$.k', 'xw_st3') WHERE k = 'pl_st3';
UPDATE mkt SET k = 'xw_st4', item_json = json_set(item_json, '$.k', 'xw_st4') WHERE k = 'pl_st4';
UPDATE mkt SET k = 'xw_ym1', item_json = json_set(item_json, '$.k', 'xw_ym1') WHERE k = 'yu_ym1';
UPDATE mkt SET k = 'xw_ym2', item_json = json_set(item_json, '$.k', 'xw_ym2') WHERE k = 'yu_ym2';
UPDATE mkt SET k = 'ql_ym3', item_json = json_set(item_json, '$.k', 'ql_ym3') WHERE k = 'yu_ym3';
UPDATE mkt SET k = 'li_ym4', item_json = json_set(item_json, '$.k', 'li_ym4') WHERE k = 'yu_ym4';

