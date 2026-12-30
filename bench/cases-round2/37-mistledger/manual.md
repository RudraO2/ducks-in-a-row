Mistledger developer library / Hosted service / Version 3.2
Inventory / Export jobs / Standard workspace

# Taking an inventory snapshot

An export is a frozen view of the stock records that match a selection at a particular point in time. A job is the work the service does to produce that view. A job has an address of its own and a file, when one is ready, has a different address. Keeping those addresses apart will save you a surprising amount of trouble when you put an export on a schedule.

This chapter follows a stock clerk who wants to compare the contents of a store at the end of each shift. The clerk runs a small program on the office computer. Someone on the other side of the building may still be receiving deliveries while the program runs. We will use the time on the job receipt to decide which shift a delivery belongs to.

## Before making a request

Open the workspace switcher and copy the short name printed below the trading name. A person who looks after several stores might have a workspace for each one or a single workspace with a location for each building. Check the locations screen if you are unsure. A location always appears inside a workspace and has a number as well as a name.

The account used by your program needs permission to read stock and create exports in the selected workspace. An account that can read a stock card in the browser may still need the second permission. Ask the workspace manager to look in the reporting section of the account page. The permission summary on that page can be printed for your change log.

Use the hosted address shown in the connection panel. The examples below give paths relative to that address. A path beginning with a slash starts at the service root. The selected workspace travels in the request header added by the official client. If you use a general purpose client, follow the connection panel instructions for setting the same header.

## Choosing the records

A selection contains a list of location numbers and an optional list of stock families. Leave the family list out to select all families at the named locations. An empty family list has a different meaning. It selects no families at all and is useful when you want to test the shape of a file without transferring real stock data.

Location numbers are strings. A store numbered 007 in the location register will be absent from a selection containing the number 7. The service checks every requested location before accepting a job. If a location is absent or no longer available to your account, the response identifies the offending position in the list. The positions start at zero.

For the shift report we use the location called Back Room and include all stock families. Our clerk has also asked for a column containing the last recorded cost. That column is available only to accounts with cost access. A request for an unavailable column returns a field error before any job is created. You can safely correct the column list and try again.

### Stock that has never moved

A stock card can exist at a location without a single recorded movement. For example a buyer may have prepared cards for a delivery that has yet to arrive. By default the export includes those cards with an empty movement date. Set the activity filter to moved if you want to leave them out of a report about recent transactions.

An item with a recorded balance of zero can still have a long movement history. To find items that have sold through, keep the movement date and the balance in separate columns and test both in your reporting program. The summary in the browser combines several states into the grey line marked No stock here.

## Submit a job

Send a POST request to /inventory/exports with a selection and a list of columns. Column order in the request determines column order in the output. The service adds a heading row even for a selection with no matching cards. Choose a heading style at submission time if your importer needs the internal column names instead of the labels used in the browser.

Give the request a reference that will make sense to the next person on shift. The reference appears in history and on the receipt. It can contain spaces. We use the shift name followed by the date written in year, month, day order so that files sorted by reference stay together in the office archive.

A successful submission returns an accepted response with a job address and a snapshot time. Save both before you start checking progress. The snapshot time is the boundary for the data in the file. A delivery recorded after that point will be missing even if the job spends a long time waiting for a worker. The next report will include it.

There is a limit of three active export jobs per standard workspace. Both queued and running jobs count towards this limit. A completed job leaves the active count even if nobody has collected the file. If you get a busy response, check the list of active jobs before starting another copy of the office program. A colleague may already have requested exactly the view you need.

### When the connection drops

Sometimes the office computer loses its connection after sending the request and before saving the receipt. Search recent history for your reference and examine the selection on a matching job. Two people can use the same reference. The combination of the submitting account, the location list and the snapshot time usually tells you which job you are looking at.

If you find the right job, save its address and continue from the status step. If you send the original selection again you will get a fresh snapshot. Even a difference of a few seconds can matter in a busy receiving bay. Make a note of which snapshot you chose in the shift book so that the next clerk can explain any discrepancy.

## Read the job resource

Send a GET request to the job address on the receipt. The response describes the state as it stood when the service received your request. Progress can move on while the response is travelling to your computer. Your program should be able to go straight from a queued response to a complete response without seeing any of the intervening work.

| Field | Type | Meaning |
| --- | --- | --- |
| state | Text | Current stage of work |
| rows_written | Integer | Data rows already committed to the output |
| wait_hint | Integer | Seconds until the next poll |
| snapshot_at | Timestamp | Cutoff for included movements |
| file | Object | Download information once complete |
| issue | Object | Explanation when processing stops early |

Wait for the interval in the response before you come back for another look. A worker scanning a large location may have very little to report for a while. If you show a progress indicator, use the count of rows written alongside the state. We cannot tell you the final number of rows until the worker has finished applying the selection.

The issue object has a short code intended for a program and a longer message intended for a reader. Use the code to choose the next action and display the message in your activity log. The wording of a message can change between maintenance releases. A translation preference on the account may also affect the wording.

## Collect the file

When the state reads complete, follow the address inside the file object. Save the response to a temporary name in the same folder as the eventual report. Close the file and check the number of data rows before giving it the name your importer watches for. This keeps the importer from opening a half written report while the office connection is slow.

The hosted file is retained for 48 hours after completion. Look at the expiry time in the file object before passing a download task to a program that runs only overnight. After expiry the job still has a place in history and you can still see the column list. To obtain fresh data you will have to submit a new job with that list.

The first line contains headings. A field containing a comma or a line break is enclosed in double quotes and a quote inside such a field appears twice. Use a reader that understands quoted fields when counting records. A description copied from a supplier catalogue can span several printed lines while belonging to a single stock card.

### A note about numbers

A balance is written with a point between the whole and fractional parts. There are no marks between groups of thousands. A cost uses the same convention but may carry more decimal places than the price label in the shop. Keep those places until you have finished multiplying by the quantity. A long shelf of inexpensive fittings can make a visible difference to the total.

Stock codes and location numbers should be imported as text. If you open the report directly in a spreadsheet the application may decide that a code with a slash in it is a date. Start with the import command and choose text for those columns before the first preview. Check the first few rows against a stock card you know.

## Browse history

The history address is /inventory/exports and accepts a GET request with optional filters for state, account and reference. Entries appear with the most recent submission first. Use the date filter to narrow a long search before asking for the first page. A date without a time begins at midnight in the workspace time zone.

A page with more entries to follow contains a cursor. Return the cursor unchanged in the next history request and keep the other filters in place. The string contains everything the service needs to continue the walk through that particular result. Leave it out to start again from the newest matching entry.

A clerk checking several pages while a delivery is being booked in might wonder where a new job has gone. The history walk keeps the upper boundary it had when you opened the first page. Start a new walk to see jobs submitted since then. The refresh button in the browser does exactly that and clears any row you had selected.

## Comparing two shifts

Start by reading the snapshot times on both receipts. Put the earlier file on the left and the later one on the right. Match rows using the pair of location number and stock code. A description can change between shifts when someone fixes a spelling mistake. Treating the description as part of the key would turn that change into a disappearance and an arrival.

Keep rows that occur on only one side of the comparison in a separate section of the report. A new card may have appeared or a location may have stopped carrying a particular line. The movement journal can tell you which happened. An empty space on one side of a comparison is worth investigating before you substitute a zero.

In our example a carton of hooks arrived while the first export was running. The receiving clerk signed for it before the snapshot but entered the movement afterwards. The hooks therefore appear in the second balance. Both clerks can see the reason by putting the journal entry beside the two receipt times. The time written on the paper delivery docket describes a different event.

## Getting help

For a question about a missing row, send the job reference, the column names and the two location numbers if a transfer was involved. A support worker can look up the selection from the job address. Leave customer names and full stock files out of the first message. We will arrange a private transfer if we need an example record.

Previous chapter · Reading stock cards
Next chapter · Receiving movement notifications

Mistledger hosted service documentation / Feedback on this article / Print a copy

The small crate in the navigation bar opens the workspace switcher. Your choice there is remembered for the rest of this browser session.
