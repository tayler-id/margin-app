# Print shop quote

The gallery gets a 10% discount on the entire run. Change `24` to `30` to price six extra prints. The last line uses `prev` for the price before the discount.

```calc
prints = 24
price = $15
prints * price
10% off prev
```

## Paper size

The order specifies inches. The framer needs centimeters.

```calc
8 inches in cm
10 inches in cm
8 inches * 10 inches
```

Press ⌘2 to see the area formula in the preview.

```math
A = w \times h = 8 \times 10 = 80\,\mathrm{in}^2
```

## Costs for this run

Edit the estimates below. A blank line ends a group, so keep `total` next to the costs.

```calc
Paper: $18
Ink: $27
Shipping: $8
total
```

## Ship date

Allow three days for printing and packing.

```calc
today + 3 days
```
