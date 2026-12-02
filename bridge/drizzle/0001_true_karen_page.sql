CREATE TABLE `mcp_event_callbacks` (
	`subscription_id` text PRIMARY KEY NOT NULL,
	`callback_url` text NOT NULL,
	`secret_ciphertext` text NOT NULL,
	`previous_secret_ciphertext` text,
	`rotation_expires_at` integer,
	`verified_at` integer NOT NULL,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
