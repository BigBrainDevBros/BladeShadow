-- cloudflare/migrations/0013_remove_ai_players.sql — 0013 Remove Ai Players SQL.

DELETE FROM mkt WHERE seller IN (SELECT id FROM users WHERE password_algo = 'ai-bot-locked') AND state != 1;
DELETE FROM econ_log WHERE uid IN (SELECT id FROM users WHERE password_algo = 'ai-bot-locked') OR uid = 'ai_system';
DELETE FROM econ WHERE uid IN (SELECT id FROM users WHERE password_algo = 'ai-bot-locked');
DELETE FROM users WHERE password_algo = 'ai-bot-locked';
DELETE FROM rate WHERE k = 'ai:tick';
DROP TABLE IF EXISTS ai_players;
