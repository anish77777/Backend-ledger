# Backend Ledger

Backend Ledger is a Node.js authentication API under development. It uses
Express, MongoDB with Mongoose, bcrypt password hashing, JSON Web Tokens, and
HTTP-only cookies.

## Current Application Flow

```mermaid
flowchart TD
    A[npm start] --> B[server.js]
    B --> C[Load .env with dotenv]
    C --> D[Connect to MongoDB]
    D --> E[Create Express app]
    E --> F[JSON and cookie middleware]
    F --> G[/api/auth]
    F --> H[/api/account]
    G --> J[User model]
    H --> K[Auth middleware]
    K --> L[Account controller]
    L --> N[Account model]
    J --> Q[(MongoDB)]
    N --> Q
```

1. `server.js` loads environment variables and starts the database connection.
2. `src/app.js` enables JSON and cookie parsing and mounts the API routes.
3. Registration and login use the user model and issue a one-day JWT cookie.
4. Account routes use authentication middleware to set `req.user`.
5. The account controller creates accounts with schema defaults when optional
   values are omitted.
6. The transaction and ledger flow documented below is the next planned stage.

## Project Structure

```text
Backend Ledger/
|-- server.js
|-- src/
|   |-- app.js
|   |-- config/
|   |   `-- db.js
|   |-- controllers/
|   |   |-- account.controller.js
|   |   `-- auth.controller.js
|   |-- middleware/
|   |   `-- authmiddleware.js
|   |-- models/
|   |   |-- account.model.js
|   |   |-- ledger.model.js
|   |   |-- transaction.model.js
|   |   `-- user.model.js
|   `-- routes/
|       |-- account.routes.js
|       `-- auth.routes.js
|-- docs/
|   `-- images/
|       `-- transfer-ledger-flow.png
|-- .env
|-- .gitignore
|-- package.json
`-- README.md
```

## User Model

| Field | Behavior |
| --- | --- |
| `name` | Required |
| `email` | Required, unique, trimmed, lowercased, and validated |
| `password` | Required, minimum 6 characters, hidden from queries by default |
| `isSystemUser` | Hidden immutable boolean; defaults to `false` and identifies trusted system users |
| `createdAt` | Added automatically by Mongoose timestamps |
| `updatedAt` | Updated automatically by Mongoose timestamps |

### Why System Middleware Explicitly Selects `isSystemUser`

The `isSystemUser` field uses `select: false`, so ordinary user queries do not
return this privileged authorization flag by default. This reduces accidental
exposure in API responses and prevents unrelated application code from relying
on a security-sensitive field it did not request.

System-only middleware needs the flag to make an authorization decision, so it
opts in explicitly:

```js
const user = await User.findById(decodedToken.id).select("+isSystemUser");
```

The leading `+` overrides the schema's `select: false` for this query only. It
does not change the schema or expose `isSystemUser` in later queries.

Selecting the field is only the data-loading step. The middleware must also
verify the value before calling `next()`:

```js
if (!user || !user.isSystemUser) {
    return res.status(403).json({
        success: false,
        message: "Forbidden: system-user access required",
    });
}

req.user = user;
next();
```

Authentication and system authorization therefore have separate jobs:

```text
Verify JWT and load user       -> confirms who sent the request
Select +isSystemUser           -> loads the normally hidden privilege flag
Check user.isSystemUser        -> authorizes the system-only operation
Call next()                    -> continues only after both checks pass
```

The current `authSystemUserMiddleware` explicitly selects and checks the field.
A normal authenticated user receives a `401` response, while a system user is
attached to `req.user` and allowed to continue to the protected handler.

For now, the application does not create or promote system users
programmatically. After creating a normal user, the developer manually changes
that user's `isSystemUser` value to `true` in MongoDB Compass. This is a
temporary development workflow; there is currently no public API endpoint for
granting system-user access.

The registration and profile APIs must not accept `isSystemUser` from request
data. Otherwise, a client could grant itself privileged access. A future
programmatic provisioning flow should be restricted to a trusted administrator
or an internal deployment process and should record an audit trail.

### Password Middleware

The model uses Mongoose pre-save document middleware:

```js
userSchema.pre("save", async function () {
    if (!this.isModified("password")) {
        return;
    }

    this.password = await bcrypt.hash(this.password, 10);
});
```

It runs before `User.create()` and `user.save()`. A new or modified password is
hashed with 10 salt rounds. An unchanged password returns early so an existing
hash is not hashed again.

The instance method `comparePassword(password)` compares a plain-text password
with the stored bcrypt hash:

```js
const isPasswordMatched = await user.comparePassword(password);
```

Because the schema sets `select: false` for passwords, login must explicitly
include the password in the query before calling the method:

```js
const user = await userModel.findOne({ email }).select("+password");
const isPasswordMatched = await user.comparePassword(password);
```

Calling `.select("+password")` after `comparePassword()` does not work because
the comparison resolves to a boolean, not a Mongoose query.

## Account Model

One user can have multiple accounts (for example, one for INR and one for USD).

| Field | Behavior |
| --- | --- |
| `user` | Required, reference to the `User` model (`ObjectId`) |
| `status` | String, restricted to `"Active"`, `"Closed"`, or `"Frozen"`. Defaults to `"Active"` |
| `currency` | Required String, defaults to `"INR"` |
| `createdAt` | Added automatically by Mongoose timestamps |
| `updatedAt` | Updated automatically by Mongoose timestamps |

### Database Index

An index is implemented on the `user` and `status` fields to optimize search queries using a binary search algorithm:

```js
accountSchema.index({ user: 1, status: 1 });
```

### Complete Schema Implementation

```js
import mongoose from "mongoose";

// one user can have multiple accounts, for example one for INR and one for USD
const accountSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: [true, "User ID is required"],
    },
    status: {
        type: String,
        enum: {
            values: ["Active", "Closed", "Frozen"],
            message: "{VALUE} is not a valid status"
        },
        default: "Active",
    },
    currency: {
        type: String,
        required: [true, "Currency is required"],
        default: "INR",
    },

}, { timestamps: true });

// index to implement fast searching that uses binary search algorithm
accountSchema.index({ user: 1, status: 1 });

const accountModel = mongoose.model("Account", accountSchema);

export default accountModel;
```

### Why the Account Index Exists

```js
accountSchema.index({ user: 1, status: 1 });
```

This compound index supports queries such as "find all active accounts owned by
this user" without scanning the entire account collection. The first index
field is `user`, so queries should normally include `user`. This index improves
lookup speed; it does not calculate balance and it does not prevent a user from
having multiple accounts.

### Account Instance and `getBalance()` Flow

`fromAccount` is the account ID received in the transfer request:

```json
{
  "fromAccount": "ACCOUNT_ID_FOR_USER_A"
}
```

The controller uses that value to load one Account document:

```js
const { fromAccount } = req.body;
const account = await accountModel.findById(fromAccount);

if (!account) {
    throw new Error("Sender account not found");
}

const balance = await account.getBalance();
```

`findById(fromAccount)` is equivalent to:

```js
accountModel.findOne({ _id: fromAccount });
```

The names have different roles:

```text
fromAccount  = request variable containing the account ID
account._id  = _id field on the Account document returned by Mongoose
this._id     = the same document ID while an Account instance method is running
```

Mongoose attaches methods defined in `accountSchema.methods` to every Account
document it returns. This is similar to an ordinary JavaScript class:

```js
class Account {
    constructor(id) {
        this._id = id;
    }

    async getBalance() {
        // `this` is the Account object before `.getBalance()`.
        return this._id;
    }
}
```

Therefore, when this code runs:

```js
const account = await accountModel.findById(fromAccount);
const balance = await account.getBalance();
```

JavaScript automatically makes `account` the value of `this` during the method
call:

```text
account.getBalance()
^^^^^^^
  this

Inside getBalance():
this === account
this._id === account._id
```

The ID is not manually passed into `getBalance()`. The calling Account object
already contains `_id`, and the object before the dot becomes `this`.

### How `this._id` Selects Ledger Entries

The instance method uses the current account's ID to select only its ledger
entries:

```js
accountSchema.methods.getBalance = async function () {
    const balanceData = await ledgerModel.aggregate([
        {
            $match: {
                account: this._id,
            },
        },
        {
            $group: {
                _id: null,
                credits: {
                    $sum: {
                        $cond: [{ $eq: ["$type", "CREDIT"] }, "$amount", 0],
                    },
                },
                debits: {
                    $sum: {
                        $cond: [{ $eq: ["$type", "DEBIT"] }, "$amount", 0],
                    },
                },
            },
        },
    ]);

    if (balanceData.length === 0) {
        return 0;
    }

    return balanceData[0].credits - balanceData[0].debits;
};
```

For example, calling `userAAccount.getBalance()` makes
`this._id = userAAccount._id`. The `$match` stage then excludes entries for all
other accounts. The `$group` stage totals User A's credits and debits, and the
method returns:

```text
balance = credits - debits
```

### Understanding the Aggregation Pipeline

`aggregate()` processes ledger documents through ordered stages. The output of
one stage becomes the input of the next stage:

```text
All ledger entries
       |
       v
$match: keep entries for this account
       |
       v
$group: calculate total credits and total debits
       |
       v
Return: total credits - total debits
```

Assume the ledger contains:

```json
[
  { "account": "A", "type": "CREDIT", "amount": 500 },
  { "account": "A", "type": "DEBIT",  "amount": 100 },
  { "account": "B", "type": "CREDIT", "amount": 900 }
]
```

#### Stage 1: `$match`

```js
{
    $match: {
        account: this._id,
    },
}
```

`$match` works like a filter. When `this._id` is account A, the entry belonging
to account B is removed. Only these documents move to the next stage:

```json
[
  { "account": "A", "type": "CREDIT", "amount": 500 },
  { "account": "A", "type": "DEBIT",  "amount": 100 }
]
```

#### Stage 2: `$group`

```js
{
    $group: {
        _id: null,
        totalCredit: {
            $sum: {
                $cond: [
                    { $eq: ["$type", "CREDIT"] },
                    "$amount",
                    0,
                ],
            },
        },
        totalDebit: {
            $sum: {
                $cond: [
                    { $eq: ["$type", "DEBIT"] },
                    "$amount",
                    0,
                ],
            },
        },
    },
}
```

`$group` combines multiple documents and calculates accumulated values.
`_id: null` means all documents received from `$match` are placed into one
group. This is appropriate because `$match` already selected one account and
the method needs one balance result.

The operators inside `$group` have these roles:

- `$eq: ["$type", "CREDIT"]` checks whether the entry's `type` equals
  `CREDIT`. The `$` in `$type` means "read the `type` field from the current
  document."
- `$cond` is MongoDB's if/then/else expression. Its array is
  `[condition, valueWhenTrue, valueWhenFalse]`.
- For a credit entry, `$cond` returns `$amount`; otherwise it returns `0`.
- The debit expression does the same check for `DEBIT`.
- `$sum` adds every value returned by `$cond`.

For the example entries, MongoDB evaluates:

```text
totalCredit = 500 + 0 = 500
totalDebit  =   0 + 100 = 100
```

The `$group` output is an array containing one result:

```json
[
  {
    "_id": null,
    "totalCredit": 500,
    "totalDebit": 100
  }
]
```

#### Optional Stage 3: `$project`

`$project` reshapes the result and can calculate the final balance inside
MongoDB:

```js
{
    $project: {
        _id: 0,
        balance: {
            $subtract: ["$totalCredit", "$totalDebit"],
        },
    },
}
```

- `_id: 0` removes the grouping `_id` from the output.
- `$subtract` calculates `totalCredit - totalDebit`.

The projected result becomes:

```json
[
  { "balance": 400 }
]
```

Because aggregation always returns an array, the method reads its first result.
Optional chaining and nullish coalescing safely return zero when a new account
has no ledger entries:

```js
return balanceData[0]?.balance ?? 0;
```

Finally, `await` receives the value returned by the async instance method:

```js
const senderBalance = await fromUserAccountDoc.getBalance();
// senderBalance is 400
```

Without a `return` inside `getBalance()`, the async method resolves to
`undefined`, so `senderBalance` would also be `undefined`.

Use normal `function` syntax for an instance method because Mongoose binds the
document to `this`. An arrow function would not receive the Account document as
its own `this`:

```js
// Correct
accountSchema.methods.getBalance = async function () {};

// Incorrect for document `this`
accountSchema.methods.getBalance = async () => {};
```

The Account model must also import `ledgerModel` before this method can query
the ledger. This section documents the flow only; it does not modify the model.

## Account API

### Create an Account

`POST /api/account`

This route is protected by `authenticateUser`. Log in first so Postman stores
the HTTP-only `token` cookie. The middleware verifies the JWT, loads the user,
and sets `req.user` before the controller runs.

An empty request body uses the schema defaults:

```json
{}
```

```json
{
  "status": "Active",
  "currency": "INR"
}
```

The client may provide values directly:

```json
{
  "status": "Active",
  "currency": "USD"
}
```

The account always belongs to the authenticated user; a client cannot choose a
different user ID.

```js
const { status, currency } = req.body;

const account = await accountModel.create({
    user: req.user._id,
    status,
    currency,
});
```

New accounts start with a ledger-derived balance of zero because they have no
credit or debit entries yet.

## Transaction and Ledger Flow

The authenticated transfer route is mounted at:

`POST /api/transaction`

The transfer controllers are currently under development. They contain the main
ledger flow and now save the `PENDING` transaction before creating ledger
entries, so ledger rows can safely reference `transaction._id`. The controllers
also use MongoDB sessions with abort/end cleanup. Idempotency handling, positive
amount validation, and same-sender concurrency protection still need to be
completed before they should be treated as production-ready.

The balance method compares ledger entry types using the uppercase
`CREDIT`/`DEBIT` enum, matching the ledger model.

The tested end-to-end flow is shown below: create users and accounts, fund User
1 from the system account, transfer from User 1 to User 2, then read balance
from ledger entries.

![End-to-end transaction flow from setup to balance](docs/images/transaction-start-to-balance-flow.svg)

![Ten-step transfer transaction process](docs/images/transaction-10-step-flow.png)

Example body:

```json
{
  "fromAccount": "USER_A_ACCOUNT_ID",
  "toAccount": "USER_B_ACCOUNT_ID",
  "amount": 100,
  "idempotencyKey": "xyz"
}
```

### Initial Funding API

`POST /api/transaction/system/initial-funding`

This route uses `authSystemUserMiddleware`, so the request must contain a valid
JWT cookie for a user whose hidden `isSystemUser` flag is `true`.

Example body:

```json
{
  "toAccount": "USER_ACCOUNT_ID",
  "amount": 1000,
  "idempotencyKey": "initial-funding-USER_ACCOUNT_ID-001"
}
```

The current controller:

1. Requires `toAccount`, `amount`, and `idempotencyKey`.
2. Loads the destination account.
3. Uses the destination currency to find an active account belonging to the
   authenticated system user.
4. Starts a MongoDB session and transaction.
5. Creates a `PENDING` transaction from the system account to the destination.
6. Appends a `DEBIT` entry for the system account and a `CREDIT` entry for the
   destination account.
7. Changes the transaction status to `COMPLETED` and commits the session.

The system user authorizes the operation, while a system account provides the
accounting source. The client does not supply `fromAccount`. Instead, the server
selects an active account owned by the authenticated system user whose currency
matches the destination account. This supports one system user owning separate
funding accounts for currencies such as INR and USD. The design assumes only one
active system account per currency.

This assumption matters because the controller currently uses `findOne()`:

```js
const systemAccountDoc = await accountModel.findOne({
  user: req.user._id,
  currency: toUserAccountDoc.currency,
  status: "Active",
});
```

If the same system user has multiple active INR accounts, MongoDB can return any
one matching account, so the debit source becomes ambiguous. During development,
keep only one active INR system account. For example, keep
`6a85d64d9eb40891bdc1ecd0` active and change test duplicates such as
`6a86bc9fc5a2b6c49df257c7` and `6a86bcd3c5a2b6c49df257c8` to `Closed` or
`Frozen`.

In other words, this endpoint is not "system user to system user account." The
system user is the trusted actor, the system account is the source account, and
`toAccount` is the requested destination account. That destination account can
belong to a normal user. For example, when the authenticated system user owns
system account `6a85d64d9eb40891bdc1ecd0` and the request body contains
`"toAccount": "6a7ae02391ee3fdfbedcf4fb"`, the saved transaction should use:

```json
{
  "fromAccount": "6a85d64d9eb40891bdc1ecd0",
  "toAccount": "6a7ae02391ee3fdfbedcf4fb"
}
```

The endpoint now aborts the MongoDB transaction on failure and always ends the
session. It does not yet check whether its `idempotencyKey` already exists,
validate that `amount` is positive, or protect against concurrent duplicate
funding. These remaining safeguards are required before production use.

### Transaction Model: One Record for the Transfer

The transaction collection stores the overall transfer request and its
lifecycle. It answers: who sent money, who received it, how much was requested,
whether processing finished, and whether the same request was already handled.

| Field | Purpose |
| --- | --- |
| `fromAccount` | Account sending the money (User A) |
| `toAccount` | Account receiving the money (User B) |
| `amount` | Transfer amount, such as `100` |
| `status` | Starts as `PENDING`, then becomes `COMPLETED`, `FAILED`, or `REVERSED` |
| `idempotencyKey` | Unique request key such as `xyz`; prevents duplicate transfers on retry |
| `createdAt`, `updatedAt` | Mongoose timestamps for the transfer lifecycle |

For the example request, the transaction document represents:

```json
{
  "fromAccount": "USER_A_ACCOUNT_ID",
  "toAccount": "USER_B_ACCOUNT_ID",
  "amount": 100,
  "status": "PENDING",
  "idempotencyKey": "xyz"
}
```

Create this transaction record in the transfer controller or transfer service,
inside the same MongoDB database transaction used to write the ledger entries.
The transaction document tracks the business operation; it is not an account
balance and it does not replace the ledger.

Changing one transaction from `PENDING` to `COMPLETED` does not create an
idempotency conflict because it is still the same MongoDB document:

```text
Transaction A
idempotencyKey: "transfer-user1-to-user2-001"
status: "PENDING"

same Transaction A later becomes:
idempotencyKey: "transfer-user1-to-user2-001"
status: "COMPLETED"
```

A conflict happens only when another request tries to create a second transaction
document with the same `idempotencyKey`:

```text
Transaction A -> idempotencyKey: "transfer-user1-to-user2-001"
Transaction B -> idempotencyKey: "transfer-user1-to-user2-001"
```

That second insert violates the unique idempotency-key index and MongoDB raises
a duplicate-key error such as `E11000 duplicate key error`. The code should catch
that error and return a friendly duplicate/idempotency response instead of a raw
`500` response.

### Ledger Model: Incoming and Outgoing Entries

`src/models/ledger.model.js` stores the financial effect on each individual
account. One transfer creates two entries linked to the same transaction ID:

| Account view | Entry type | Amount | Balance effect | Meaning |
| --- | --- | ---: | ---: | --- |
| User A | `DEBIT` | `100` | `-100` | Outgoing money |
| User B | `CREDIT` | `100` | `+100` | Incoming money |

The current ledger fields are:

```js
{
    account: ObjectId,     // account affected by the entry
    transaction: ObjectId, // links the entry to transaction.model.js
    amount: 100,           // stored as a positive amount
    type: "CREDIT" | "DEBIT"
}
```

The ledger uses `ref: "transaction"` because the current transaction model is
registered as `mongoose.model("transaction", transactionSchema)`. The `ref`
value must exactly match the registered Mongoose model name.

Example documents for one transfer:

```json
[
  {
    "transaction": "TRANSACTION_ID",
    "account": "USER_A_ACCOUNT_ID",
    "type": "DEBIT",
    "amount": 100
  },
  {
    "transaction": "TRANSACTION_ID",
    "account": "USER_B_ACCOUNT_ID",
    "type": "CREDIT",
    "amount": 100
  }
]
```

The outgoing and incoming entries must be created together. If the debit works
but the credit fails, the entire MongoDB database transaction must roll back.
This prevents money from disappearing or being created accidentally.

### Creating Ledger Entries: `new + save()` or `create()`

Both approaches insert a ledger document, but they express the steps
differently.

#### Option 1: Construct a document and save it

```js
const debitLedgerEntry = new ledgerModel({
    account: fromAccount,
    transaction: transaction._id,
    amount,
    type: "DEBIT",
});

await debitLedgerEntry.save({ session });
```

`new ledgerModel()` runs synchronously and creates a Mongoose document in
memory. It does not contact MongoDB, so it does not need `await`. The asynchronous
`.save()` operation validates and inserts that document into MongoDB:

```text
new ledgerModel(data)       -> document exists only in application memory
document.save({ session })  -> document is written inside the transaction
```

The variable name must remain consistent. If the document is declared as:

```js
const debitLedgerEntry = new ledgerModel(data);
```

save that same variable:

```js
await debitLedgerEntry.save({ session }); // correct
await debitLedger.save({ session });      // wrong variable
```

#### Option 2: Create and save in one call

`create()` constructs and saves documents in one asynchronous operation:

```js
const [debitLedgerEntry, creditLedgerEntry] = await ledgerModel.create(
    [
        {
            account: fromAccount,
            transaction: transaction._id,
            amount,
            type: "DEBIT",
        },
        {
            account: toAccount,
            transaction: transaction._id,
            amount,
            type: "CREDIT",
        },
    ],
    { session }
);
```

The array form allows both entries to receive the same session. The debit and
credit then belong to the same atomic MongoDB transaction.

`create()` itself does not provide rollback and does not automatically delete a
document when a later operation fails. Without a session, the document is saved
permanently unless application code explicitly removes it:

```text
create() without a session
  -> document is saved immediately
  -> a later failure does not delete it

create() with the shared session
  -> write participates in the MongoDB transaction
  -> commitTransaction() keeps it
  -> abortTransaction() rolls it back
```

For rollback to work, every related write must receive the same session and the
error path must explicitly abort the transaction:

```js
try {
    session.startTransaction();

    const [transaction] = await transactionModel.create([data], { session });
    await ledgerModel.create([debitData], { session });
    await ledgerModel.create([creditData], { session });

    await session.commitTransaction();
} catch (error) {
    await session.abortTransaction();
    throw error;
} finally {
    await session.endSession();
}
```

Conceptually, `create()` performs:

```text
new ledgerModel(data)
        +
save({ session })
```

The current ledger enum is case-sensitive:

```js
values: ["CREDIT", "DEBIT"]
```

The enum is case-sensitive, so controller writes and balance aggregation
conditions must use `"DEBIT"` and `"CREDIT"` exactly.

### Immutable, Append-Only Ledger

The `account`, `transaction`, `amount`, and `type` fields use
`immutable: true`. After an entry is created, these financial facts must not be
changed. Without immutability, code could turn a `DEBIT` into a `CREDIT`, change
`100` to `1`, or move an entry to another account and silently rewrite history.

```js
account:     { /* ... */ immutable: true },
transaction: { /* ... */ immutable: true },
amount:      { /* ... */ immutable: true },
type:        { /* ... */ immutable: true }
```

The intended lifecycle is append-only:

```text
Create ledger entry  -> allowed
Update ledger entry  -> blocked
Replace ledger entry -> blocked
Delete ledger entry  -> blocked
Correction needed    -> create a new reversing entry
```

For example, never edit an incorrect `Debit 100`. Create a compensating
`Credit 100`, link the correction through the appropriate transaction record,
and then create the correct entry. This keeps the complete audit history.

New ledger inserts are allowed because the model does not block the `save` hook.
Update, replacement, and deletion operations remain blocked, while each financial
field also uses `immutable: true`. Database permissions are still needed if
other applications can write directly to MongoDB.

The compound unique index adds another protection:

```js
ledgerSchema.index({ account: 1, transaction: 1 }, { unique: true });
```

It allows only one entry for a particular account in a particular transaction.
Because User A and User B have different account IDs, the same transaction can
still have one outgoing entry and one incoming entry.

```text
Transaction document = status and transfer details
Ledger entries       = actual movement into and out of accounts
```

### Transfer Steps

The transfer controller or service follows this ten-step process:

1. **Validate the request.** Confirm that `fromAccount`, `toAccount`, `amount`,
   and `idempotencyKey` exist, have valid types, and that the authenticated user
   owns the sender account. Also confirm the accounts are different, active,
   and use the same currency.
2. **Check idempotency.** Search for a transaction with the unique key `xyz`.
   If the same request was already handled, return the existing result instead
   of transferring money again. Reject the key if it is reused with different
   transfer details.
3. **Verify that the amount is positive.** Reject zero, negative, `NaN`, or
   otherwise invalid amounts.
4. **Calculate the sender balance from the ledger.** Query the ledger on demand
   and calculate `total credits - total debits`. Do not read or change a
   hardcoded balance field.
5. **Check sufficient funds and create the transaction.** Reject the request if
   User A's calculated balance is less than the transfer amount. Otherwise,
   create the transaction document with status `PENDING`.
6. **Create the sender debit entry.** Inside an atomic MongoDB transaction,
   append User A's immutable `DEBIT` entry for `100`. This ledger entry is the
   outgoing balance effect; no account balance property is directly reduced.
7. **Create the receiver credit entry.** In the same MongoDB transaction,
   append User B's immutable `CREDIT` entry for `100`. This is the incoming
   balance effect, linked to the same transaction ID.
8. **Mark the transaction completed.** Change only the transaction lifecycle
   status from `PENDING` to `COMPLETED`. The immutable ledger entries remain
   unchanged.
9. **Commit the MongoDB session.** Commit the debit, credit, and completion
   together. If any database operation fails, abort the session and roll back
   every ledger change so a one-sided transfer cannot remain.
10. **Send an email or notification after commit.** Notify both users only after
    the database confirms success. Notification failure must not reverse or
    repeat an already committed financial transfer; it should be retried
    separately.

Steps 6–9 form the atomic financial unit:

```text
Begin MongoDB transaction
  -> append sender DEBIT
  -> append receiver CREDIT
  -> mark transaction COMPLETED
Commit
```

### Why Create a MongoDB Session?

```js
const session = await mongoose.startSession();
session.startTransaction();
```

A session provides the context that connects several MongoDB operations to the
same database transaction. Without a shared session, saving the transaction,
debit, and credit would be three independent writes:

```text
Transaction saved       -> succeeds
Sender Debit saved      -> succeeds
Receiver Credit saved   -> fails
```

That failure would leave a one-sided transfer. With one session, MongoDB can
commit all related writes together or abort all of them together:

```text
Shared session
  |-- save transaction as PENDING
  |-- save sender Debit
  |-- save receiver Credit
  `-- update transaction to COMPLETED

All succeed -> commitTransaction()
Any fails   -> abortTransaction()
```

Starting a session is not enough by itself. Every operation that belongs to the
atomic unit must receive the same session:

```js
await transaction.save({ session });
await debitLedger.save({ session });
await creditLedger.save({ session });
await transaction.save({ session });
```

After all database operations succeed:

```js
await session.commitTransaction();
```

On failure:

```js
await session.abortTransaction();
```

Always release the session afterward:

```js
finally {
    await session.endSession();
}
```

The MongoDB transaction is used for **atomicity**, not because it is cheaper
than locking. Multi-document transactions add work and use MongoDB's locking
and concurrency-control mechanisms internally.

The session also does not automatically prevent this race:

```text
Sender balance = 100
Transfer A reads 100 and tries to spend 80
Transfer B reads 100 and tries to spend 80
```

Both requests may initially see sufficient funds. Preventing that requires an
additional same-sender concurrency strategy, such as an atomic account-version
update, an atomic cached available-balance condition, or serialized processing
per account.

The correct responsibilities are:

```text
MongoDB session/transaction -> prevents partial debit and credit writes
Concurrency control         -> prevents simultaneous overspending
```

Email and notification work deliberately stays outside the database
transaction. External network calls are slow and cannot be rolled back by
MongoDB. In a production system, an outbox record committed with the transfer
can make step 10 reliable without risking a duplicate transfer.

The two entries must balance:

```text
User A debit:  -100
User B credit: +100
Total:            0
```

### Why Balance Is Not Hardcoded

The ledger is the source of truth:

```text
balance = total credits - total debits
```

A hardcoded balance has no complete audit trail and can drift when requests are
retried, a process fails halfway, or concurrent transfers occur. A cached
balance can be added later for performance, but it must be updated atomically
with the ledger and must always be rebuildable from ledger entries.

The current balance endpoint is:

`GET /api/account/balance/:accountId`

The response returns the account document and the calculated balance separately.
The account document itself does not store a `balance` field:

```json
{
  "account": {
    "_id": "6a86c28aebd88ed052d6b526",
    "user": "6a86c277ebd88ed052d6b525",
    "status": "Active",
    "currency": "INR"
  },
  "message": "Account balance fetched successfully",
  "balance": 4000
}
```

This tested result came from funding User 1 with `5000` and then transferring
`1000` from User 1 to User 2:

```text
5000 - 1000 = 4000
```

### Why the Transaction Indexes Exist

```js
transactionSchema.index({ idempotencyKey: 1 }, { unique: true });
transactionSchema.index({ fromAccount: 1 });
transactionSchema.index({ toAccount: 1 });
```

- The unique idempotency-key index prevents two transaction documents from using
  the same key, even when identical HTTP requests arrive together. Updating the
  same document from `PENDING` to `COMPLETED` is allowed; inserting a second
  document with the same key is not.
- The `fromAccount` index speeds up sent-transaction history ordered newest
  first.
- The `toAccount` index speeds up received-transaction history ordered newest
  first.

### Why the Ledger Index Exists

```js
ledgerSchema.index({ account: 1, transaction: 1 }, { unique: true });
```

- It prevents the same account from receiving two ledger entries for one
  transaction.
- It supports looking up an account's entry for a particular transaction.
- It still permits the normal pair because the sender and receiver use
  different account IDs.

MongoDB multi-document transactions require a replica set. Use MongoDB Atlas or
run local MongoDB as a replica set; a standalone local MongoDB server cannot
execute this planned atomic transfer flow.

## Authentication API

### Register

`POST /api/auth/register`

Request body:

```json
{
  "name": "Example User",
  "email": "user@example.com",
  "password": "secret123"
}
```

Registration flow:

1. Require `name`, `email`, and `password`.
2. Check whether the email is already registered.
3. Create the user.
4. Hash the password through pre-save middleware.
5. Sign a JWT containing the user ID.
6. Set the token cookie and return the user details and token.

Success status: `201 Created`.

### Login

`POST /api/auth/login`

Request body:

```json
{
  "email": "user@example.com",
  "password": "secret123"
}
```

Login flow:

1. Require `email` and `password`.
2. Find the user and explicitly select the hidden password.
3. Compare the submitted password with the stored hash.
4. Sign a new JWT when the password matches.
5. Set the token cookie and return the user details and token.

Success status: `200 OK`.

The intended cookie settings are `httpOnly`, `secure`, `sameSite: "strict"`,
and a one-day expiration. A `secure` cookie is sent only over HTTPS, so local
HTTP development normally needs environment-based cookie configuration.

### Logout and Token Blacklist

`POST /api/auth/logout`

Logout reads the JWT from the `token` cookie or from an `Authorization` header,
saves it in the token blacklist collection, then clears the cookie:

```js
const token = req.cookies.token || req.headers.authorization?.split(" ")[1];

const blackListedToken = new tokenBlackListModel({ token });
await blackListedToken.save();

res.clearCookie("token");
```

`res.clearCookie("token")` is not enough by itself. It only removes the cookie
from the current browser or Postman cookie jar. A JWT is stateless, so the same
token can still be reused until it expires if someone copied it into an
`Authorization: Bearer <token>` header.

The blacklist makes logout server-side. After logout, protected middleware checks
whether the submitted token exists in the blacklist before trusting it:

```js
const isBlacklisted = await tokenBlackListModel.findOne({ token });
if (isBlacklisted) {
    return res.status(401).json({
        success: false,
        message: "Unauthorized: token is blacklisted",
    });
}
```

Expected response when a logged-out token is reused:

```json
{
  "success": false,
  "message": "Unauthorized: token is blacklisted"
}
```

The blacklist model uses a TTL index on `blackListedAt`, so logout tokens are
removed after roughly the same lifetime as the one-day JWT:

```js
tokenBlackListSchema.index(
  { blackListedAt: 1 },
  { expireAfterSeconds: 24 * 60 * 60 }
);
```

## Local Setup

Requirements:

- Node.js
- npm
- MongoDB

Install dependencies:

```bash
npm install
```

Create `.env`:

```env
MONGO_URI=mongodb://localhost:27017/backend-ledger
JWT_SECRET=replace-with-a-long-random-secret
PORT=3000
```

The real `.env` and `node_modules` are ignored by Git.

Start the server:

```bash
npm start
```

Development mode:

```bash
npm run dev
```

The development command requires `nodemon`.

## Nodemailer and Gmail Setup

This project uses **Nodemailer** for email delivery. All SMTP and Google OAuth 2.0 credentials must be stored securely in `.env` and never committed to version control.

---

### 1. Installation

Run the following command to install the package:

```bash
npm install nodemailer
```

---

### 2. Authentication Methods

You can configure Nodemailer to authenticate with Gmail in one of two ways:

#### Option A: Google Cloud OAuth 2.0 (Recommended for Deployment)

OAuth 2.0 is the most secure method because it relies on refresh tokens instead of storing raw passwords in your configuration files.

##### Step 1: Create a Google Cloud Project
1. Open the [Google Cloud Console](https://console.cloud.google.com/).
2. Create and select a new project (e.g., named `Backend Ledger`).

##### Step 2: Enable the Gmail API
1. Open the navigation drawer and go to **APIs & Services > Library**.
2. Search for **Gmail API** and click **Enable**.

##### Step 3: Configure the OAuth Consent Screen
1. Go to **Google Auth Platform > Branding** (or **APIs & Services > OAuth consent screen**).
2. Choose **External** for the user type and click **Create**.
3. Enter your app branding info:
   - **App name:** `Backend Ledger`
   - **User support email:** (your Gmail account)
   - **Developer contact email:** (your email)
4. Under **Audience / Test Users**:
   - Since the app is in testing mode, Google restricts access. You **MUST** add the sender Gmail address as a **Test user** to authorize it.
5. Under **Data Access / Scopes**:
   - Add the Gmail full scope: `https://mail.google.com/`.

##### Step 4: Create OAuth Credentials (Client ID & Secret)
1. Go to **Google Auth Platform > Clients** (or **APIs & Services > Credentials**).
2. Click **Create Credentials** and select **OAuth client ID**.
3. Select **Web application** for the Application Type.
4. Name it `Backend Ledger Mailer`.
5. Under **Authorized redirect URIs** (NOT *Authorized JavaScript origins*), add this exact URI:
   ```text
   https://developers.google.com/oauthplayground
   ```
   > [!IMPORTANT]
   > Do not paste this URI under **Authorized JavaScript origins**. The JavaScript origins field requires origin-only URIs (without paths or trailing slashes). Pasting it there will trigger the error: `"Invalid origin: URIs must not contain a path or end with '/'."` Leave **Authorized JavaScript origins** blank.
6. Click **Create** and copy the generated **Client ID** and **Client Secret**.

##### Step 5: Generate the Refresh Token
1. Open the [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground/).
2. Open the **gear icon** settings in the top right.
3. Check **Use your own OAuth credentials** and enter your Client ID and Client Secret.
4. In the scope input field on the left, enter:
   ```text
   https://mail.google.com/
   ```
5. Click **Authorize APIs** and log in with your sender Gmail account (click *Advanced* -> *Go to Backend Ledger* to bypass the verification warning).
6. Click **Exchange authorization code for tokens** and copy the generated **Refresh token** (do not use the temporary Access token).

*Note: Refresh tokens for unverified external apps in Testing status automatically expire after 7 days.*

##### Step 6: Add Credentials to `.env`
```env
GMAIL_USER=youraccount@gmail.com
GMAIL_FROM="Backend Ledger <youraccount@gmail.com>"
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REFRESH_TOKEN=your-refresh-token
```

---

#### Option B: App Passwords (Quick Local Setup)

If you prefer a simpler local setup without Google Cloud Console credentials, you can use a Gmail App Password:

1. Open your [Google Account Security Settings](https://myaccount.google.com/security) and enable **2-Step Verification**.
2. Open the [App Passwords Page](https://myaccount.google.com/apppasswords), enter `Backend Ledger` as the app name, and click **Create**.
3. Copy the 16-character code (exclude spaces when pasting).
4. Add credentials to `.env`:
   ```env
   GMAIL_USER=youraccount@gmail.com
   GMAIL_APP_PASSWORD=abcdefghijklmnop
   GMAIL_FROM="Backend Ledger <youraccount@gmail.com>"
   ```

*Note: Do not use your account's regular Google login password.*

---

### 3. Code Implementation

Since this project runs as an ES Module (`"type": "module"` in `package.json`), configure and export your transporter using `import`/`export` syntax.

#### Mailer Configuration (`src/config/mailer.js`)

Create this file to dynamically support both OAuth 2.0 and App Passwords:

```javascript
import nodemailer from "nodemailer";
import dotenv from "dotenv";

dotenv.config();

let transporter;

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN) {
    // OAuth 2.0 Configuration
    transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
            type: "OAuth2",
            user: process.env.GMAIL_USER,
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            refreshToken: process.env.GOOGLE_REFRESH_TOKEN,
        },
    });
} else {
    // App Password Configuration
    transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
            user: process.env.GMAIL_USER,
            pass: process.env.GMAIL_APP_PASSWORD,
        },
    });
}

export default transporter;
```

#### Sending Emails in Controllers

Import the mailer helper to send emails inside your logic (e.g., when a user registers):

```javascript
import transporter from "../config/mailer.js";

// Inside register controller:
try {
    const user = await userModel.create({ name, email, password });

    // Send email asynchronously
    transporter.sendMail({
        from: process.env.GMAIL_FROM,
        to: user.email,
        subject: "Welcome to Backend Ledger",
        text: `Hello ${user.name},\n\nWelcome to Backend Ledger!`,
        html: `<h1>Welcome, ${user.name}!</h1>`,
    }).catch(err => {
        console.error("Email sending failed:", err.message);
    });

} catch (error) {
    // Handle database or registration error
}
```

---

### 4. Verification and Troubleshooting

Run `await transporter.verify()` during server start to test the connection settings without sending mail.

#### Common Errors & Solutions:
- **`Invalid login`**: Make sure you are using a 16-character App Password, not your regular Gmail account password.
- **`invalid_grant`**: The refresh token has expired or is invalid. Regenerate a new refresh token using the OAuth Playground.
- **`redirect_uri_mismatch`**: Verify that `https://developers.google.com/oauthplayground` is added exactly under Authorized Redirect URIs in your Google Cloud Client settings.
- **`Invalid origin: URIs must not contain a path or end with '/'`**: You pasted the playground URL under **Authorized JavaScript origins** instead of **Authorized redirect URIs**. Move it to the redirect URIs field and leave the JavaScript origins field empty.
- **`access_denied`**: Ensure the account you authenticated with is added under the **Test users** list on your OAuth Consent Screen settings page.
- **Works locally only**: Remember to configure the environment secrets on your hosting provider platform in production.


---

### 5. Complete Email Service and Postman Test Endpoint

The project uses ES modules because `package.json` contains `"type": "module"`.
Use the following code exactly. It corrects two important mistakes in the current
service: the result of `sendMail()` must be assigned to `info`, and
`sendRegistrationEmail()` must send to `userEmail` rather than an undefined
`email` variable.

#### Step 1: Email service (`src/services/email.service.js`)

```javascript
import nodemailer from "nodemailer";

const hasOAuthCredentials =
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.GOOGLE_REFRESH_TOKEN;

const auth = hasOAuthCredentials
    ? {
          type: "OAuth2",
          user: process.env.GMAIL_USER,
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          refreshToken: process.env.GOOGLE_REFRESH_TOKEN,
      }
    : {
          user: process.env.GMAIL_USER,
          pass: process.env.GMAIL_APP_PASSWORD,
      };

const transporter = nodemailer.createTransport({
    service: "gmail",
    auth,
});

const verifyConnection = async () => {
    await transporter.verify();
    console.log("Gmail transporter verified");
};

const sendEmail = async ({ to, subject, text, html }) => {
    const info = await transporter.sendMail({
        from:
            process.env.GMAIL_FROM ||
            `Backend Ledger <${process.env.GMAIL_USER}>`,
        to,
        subject,
        text,
        html,
    });

    console.log("Email sent:", info.messageId);
    return info;
};

const sendRegistrationEmail = async (userEmail, name) => {
    return sendEmail({
        to: userEmail,
        subject: "Welcome to Backend Ledger",
        text:
            `Hello ${name},\n\n` +
            "Welcome to Backend Ledger!\n\n" +
            "Thank you for registering with us.\n\n" +
            "Regards,\nBackend Ledger Team",
        html: `
            <h1>Welcome to Backend Ledger</h1>
            <p>Hello ${name},</p>
            <p>Thank you for registering with us.</p>
            <p>Regards,<br>Backend Ledger Team</p>
        `,
    });
};

export default {
    verifyConnection,
    sendEmail,
    sendRegistrationEmail,
};
```

Do not use `nodemailer.getTestMessageUrl(info)` with Gmail. That helper is for
Ethereal test accounts; for Gmail, use `info.messageId` and check the recipient
inbox and spam folder.

#### Step 2: Test-email controller (`src/controllers/email.controller.js`)

```javascript
import emailService from "../services/email.service.js";

const sendTestEmailController = async (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.status(400).json({
                message: "Email is required",
            });
        }

        const info = await emailService.sendEmail({
            to: email,
            subject: "Backend Ledger Nodemailer Test",
            text: "Your Backend Ledger Gmail configuration is working.",
            html: `
                <h1>Email configuration successful</h1>
                <p>Your Backend Ledger Gmail configuration is working.</p>
            `,
        });

        return res.status(200).json({
            message: "Test email sent successfully",
            messageId: info.messageId,
        });
    } catch (error) {
        console.error("Test email failed:", error.message);

        return res.status(500).json({
            message: "Test email could not be sent",
            error: error.message,
        });
    }
};

export { sendTestEmailController };
```

This endpoint waits for Gmail to respond. Therefore, a `200` response means
Gmail accepted the message, while a `500` response contains the authentication
or delivery error needed for debugging.

#### Step 3: Test-email route (`src/routes/email.routes.js`)

```javascript
import express from "express";
import { sendTestEmailController } from "../controllers/email.controller.js";

const router = express.Router();

router.post("/test", sendTestEmailController);

export default router;
```

#### Step 4: Mount the route (`src/app.js`)

Replace `src/app.js` with:

```javascript
import express from "express";
import authRoutes from "./routes/auth.routes.js";
import emailRoutes from "./routes/email.routes.js";

const app = express();

app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/email", emailRoutes);

export default app;
```

The final route is:

```text
POST /api/email/test
```

#### Step 5: Environment configuration

Choose only one authentication method.

For an App Password:

```env
GMAIL_USER=youraccount@gmail.com
GMAIL_APP_PASSWORD=your-16-character-app-password
GMAIL_FROM="Backend Ledger <youraccount@gmail.com>"
```

For OAuth 2.0:

```env
GMAIL_USER=youraccount@gmail.com
GMAIL_FROM="Backend Ledger <youraccount@gmail.com>"
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REFRESH_TOKEN=your-refresh-token
```

Restart the server whenever `.env` changes.

#### Step 6: Postman test

Start the API:

```bash
npm run dev
```

Create this request in Postman:

```http
POST http://localhost:3000/api/email/test
Content-Type: application/json
```

Select **Body > raw > JSON** and enter an email address whose inbox you can
check:

```json
{
  "email": "recipient@example.com"
}
```

Successful response:

```json
{
  "message": "Test email sent successfully",
  "messageId": "<generated-message-id@gmail.com>"
}
```

Missing-email response:

```json
{
  "message": "Email is required"
}
```

Authentication or Gmail failure:

```json
{
  "message": "Test email could not be sent",
  "error": "The Gmail or OAuth error appears here"
}
```

A successful API response means Gmail accepted the message. Check the recipient's
Inbox, Spam, and Promotions folders. It does not guarantee that every receiving
mail server will place the message in the inbox.

#### Step 7: Registration-email integration

The registration controller already calls the email service. Use a non-blocking
call after the successful registration response so a temporary email failure
does not change a successfully created user into an API failure:

```javascript
res.status(201).json({
    message: "User registered successfully",
    user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
    },
    token,
});

void emailService
    .sendRegistrationEmail(user.email, user.name)
    .catch((error) => {
        console.error("Registration email failed:", error.message);
    });
```

In a larger production system, send registration emails through a job queue
instead of relying on an in-process background promise.

### Complete email flow

```mermaid
flowchart TD
    A[Postman sends POST /api/email/test] --> B[Express parses JSON]
    B --> C[/api/email route]
    C --> D[sendTestEmailController]
    D --> E{Email provided?}
    E -- No --> F[Return 400]
    E -- Yes --> G[emailService.sendEmail]
    G --> H[Nodemailer transporter]
    H --> I{Authentication method}
    I -- App Password --> J[Gmail verifies App Password]
    I -- OAuth 2.0 --> K[Google exchanges refresh token for access token]
    J --> L[Gmail SMTP accepts message]
    K --> L
    L --> M[Return messageId]
    M --> N[Controller returns 200]
    H -- Authentication or SMTP error --> O[Controller returns 500]
```

Registration uses the same service:

```text
POST /api/auth/register
        |
        v
Create user and JWT
        |
        +--> Return 201 to the client
        |
        +--> sendRegistrationEmail(user.email, user.name)
                 |
                 v
              Gmail SMTP
                 |
                 v
           User receives welcome email
```
