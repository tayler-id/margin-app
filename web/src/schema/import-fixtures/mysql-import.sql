CREATE TABLE `authors` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `born` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
CREATE TABLE `books` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `author_id` int NOT NULL,
  `title` varchar(200) NOT NULL,
  `pages` int DEFAULT NULL,
  `feeling` enum('calm','busy') DEFAULT 'calm',
  `price` decimal(8,2) DEFAULT '0.00',
  `made` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `words` int GENERATED ALWAYS AS ((`pages` * 300)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `books_title` ((lower(`title`))),
  KEY `books_author` (`author_id`),
  CONSTRAINT `books_ibfk_1` FOREIGN KEY (`author_id`) REFERENCES `authors` (`id`) ON DELETE CASCADE,
  CONSTRAINT `books_chk_1` CHECK ((`pages` > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
