CREATE TABLE `chat_checkpoints` (
	`target_id` text NOT NULL,
	`chat_id` text NOT NULL,
	`cursor` text,
	`anchor_message_id` text,
	`pending_anchor_message_id` text,
	`started_at` text NOT NULL,
	PRIMARY KEY(`target_id`, `chat_id`)
);
--> statement-breakpoint
CREATE TABLE `deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`subscription_id` text NOT NULL,
	`event_id` text NOT NULL,
	`body` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`settled_at` integer,
	`last_error` text,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deliveries_identity` ON `deliveries` (`subscription_id`,`event_id`);--> statement-breakpoint
CREATE INDEX `deliveries_due` ON `deliveries` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `seen_messages` (
	`target_id` text NOT NULL,
	`chat_id` text NOT NULL,
	`message_id` text NOT NULL,
	`observed_at` text NOT NULL,
	PRIMARY KEY(`target_id`, `chat_id`, `message_id`)
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`event_name` text NOT NULL,
	`chat_ids_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	`cancelled_at` integer
);
