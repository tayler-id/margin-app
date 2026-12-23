# Abbreviations in Margin

In the editor, put the cursor at the end of a line inside a block and press Tab. Press Command-Z once to restore the abbreviation.

## Create a users table

Each user has a primary key and an email address. The address must be present and unique.

```sql
table:users>id:uuid.pk+email:text.required.unique
```

After expanding the first block, add ` REFERENCES` and a trailing space after `user_id uuid` in this block. Choose `users (id)` from the suggestions.

```sql
CREATE TABLE orders (
  id uuid PRIMARY KEY,
  user_id uuid
);
```

## Build a list

Press Tab again to move to the next list item.

```html
ul>li*3
```

## Set the margins

```css
m10
```
