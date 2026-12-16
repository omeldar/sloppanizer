# Reports from other websites (intake keys)

Any of your websites can have its own "report a bug / request a feature" form that lands as a todo in one
of your Sloppanizer projects, like the form inside Sloppanizer does for the Sloppanizer project.

1. In Sloppanizer, open the project's settings (**Projects**, the project's **Settings**, at
   `/projects/<project>/settings`) or **Settings, Intake keys** (`/settings/intake`, every project's keys),
   and choose **New intake key**: a name, the project the reports go to (fixed on a project's page), the
   site's short name (it becomes the label `source::<site>`), and the addresses of the sites that may send
   from a browser (e.g. `https://goh.omeldar.com`). Copy the key: it is shown once.
2. Put the form below on the site.
3. Reports arrive in that project as todos labelled `type::bug` or `type::feature` and `source::<site>`.

## What a key can do

Nothing but add a report to its one project. It cannot read anything, cannot touch other projects, and
cannot set labels, people, dates or anyone to work on it. A key used in a web page is public, so:

- **Sites:** a browser may use it only on the sites listed for it (the browser's `Origin`). A key with no
  sites works only from a server. This keeps other websites from embedding your key; it does not stop a
  script, which can send any `Origin` it likes. The limits below are what hold.
- **Limits:** 10 reports per 10 minutes from one IP address, and the key's own limit per hour (30 unless you
  set another, at most 500). Over a limit the answer is `429` with `Retry-After`.
- **Sizes:** title up to 200 characters, description 5000, page 500, name 100, contact 200; the request body
  up to 32 KB. Unknown fields are refused (`422`).
- **Bots:** a hidden field `website` that people leave empty. A report with it filled in is answered as
  received and dropped.
- **Change** a key's name, sites and limit per hour on either page (**Change**); the key itself stays the
  same, so the site keeps working. Its project and site name are fixed: for another one, make a new key.
- **Revoke** a key on either page; it stops working at once. Archiving its project pauses it (refused until
  the project is restored); deleting its project deletes it.

**Incoming text is untrusted.** The todo's description says which key and site it came from, then holds
everything the visitor sent (page, name, contact, description) inside one plain-text block: links, images
and Markdown in it do nothing. The title is one line of plain text. **Reports never get the `agent` label**:
read them first and add it by hand, so text a stranger typed never starts an assistant's work by itself.

## API

`POST https://organizerapi.omeldar.cloud/api/v1/intake` (no `Authorization` header; the key is in the body)

```json
{
  "key": "spi_…",
  "kind": "bug",
  "title": "The map does not load",
  "description": "Since this morning, on Firefox.",
  "page": "/minecraft/map",
  "name": "Bob",
  "contact": "bob@example.com"
}
```

`kind` is `bug` or `feature`; `title` is required, the rest optional. Answers:

| Status | When |
| --- | --- |
| `201` `{ "received": true }` | Added (or dropped as a bot) |
| `401` | The key does not exist, was revoked, or its project is gone |
| `403` | Sent from a browser on a site the key does not list |
| `422` | A field is missing, too long or unknown |
| `429` | Over a limit; `Retry-After` says when to try again |

Browsers send a CORS preflight first; the endpoint answers it for any site and then refuses the report
itself when the site is not on the key's list. Nothing in the answer is secret.

From a server, the same call without an `Origin` header (use a key with no sites, kept on the server):

```sh
curl -s https://organizerapi.omeldar.cloud/api/v1/intake \
  -H 'content-type: application/json' \
  -d '{"key":"spi_…","kind":"feature","title":"Dark mode"}'
```

## Form to copy

Plain HTML and JavaScript, no library. Replace `KEY` with the intake key and adjust the text. The page path is
sent along, so you know where it happened.

```html
<form id="report" hidden>
  <label>Kind
    <select name="kind"><option value="bug">Bug</option><option value="feature">Feature request</option></select>
  </label>
  <label>Title <input name="title" maxlength="200" required /></label>
  <label>What happened, or what you would like <textarea name="description" maxlength="5000"></textarea></label>
  <label>Your name (optional) <input name="name" maxlength="100" /></label>
  <label>How to reach you (optional) <input name="contact" maxlength="200" /></label>
  <!-- Leave this hidden: bots fill it in. -->
  <input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true" />
  <button type="submit">Send</button>
  <p id="report-status" role="status"></p>
</form>
<button type="button" onclick="document.getElementById('report').hidden = false">Report a bug / request a feature</button>
<script>
  document.getElementById("report").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = document.getElementById("report-status");
    const data = Object.fromEntries(new FormData(form));
    status.textContent = "Sending…";
    try {
      const response = await fetch("https://organizerapi.omeldar.cloud/api/v1/intake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: "KEY", ...data, page: location.pathname }),
      });
      if (response.ok) {
        form.reset();
        status.textContent = "Thanks, it is in.";
      } else {
        const body = await response.json().catch(() => null);
        status.textContent = body?.error?.message ?? "That did not work. Try again later.";
      }
    } catch {
      status.textContent = "That did not work. Check your connection and try again.";
    }
  });
</script>
```

Empty optional fields are sent as empty strings, which the API takes as "not given".
