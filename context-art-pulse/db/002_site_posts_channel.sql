-- R23: a site with sfw and nsfw sources gets one post in each of 🔍sites / 🔞sites-nsfw
alter table site_posts drop constraint site_posts_pkey;
alter table site_posts add primary key (site_id, channel_id);
