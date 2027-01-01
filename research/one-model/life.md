# Do the versions live that the app makes for a model?

2027-01-01, for [ADR 0144](../../docs/adr/0144-every-scene-in-every-model.md). Each row is one run with seed 111 on WebGPU of a scene on a model for
which the app made the settings (`src/model/derive.ts`). `life.sh` runs them. Slime mold ran 6,000 steps, the two others 4,000. These are
short runs: they show that the colony lives and looks whole, and not what it does in an experiment.

- **Agents**: alive at the end, one number for each strain. In every run each strain has at least 15 % of its first agents, and every strain that starts on a food has grown.
- **Ground with plasm**: the share of the grid whose trail is above the low level of a strain.
- **Foods**: how many have plasm at their rim, of all.

What is missing: on Slime mold the Foraging maze and the Snail maze have not reached their second food after 6,000 steps, and on Jones the Snail maze
and the Slime gate after 4,000. Several strains on Slime mold lie on each other in fine threads, as ADR 0138 says.

| Model      | Scene            | Grid        | Agents                             | Ground with plasm | Foods      |
| ---------- | ---------------- | ----------- | ---------------------------------- | ----------------- | ---------- |
| Slime mold | three-networks   | 768 × 768   | 330,264, 330,257, 330,268          | 69 %              | 12 of 12   |
| Slime mold | two-networks     | 880 × 584   | 431,622, 431,647                   | 87 %              | 9 of 9     |
| Slime mold | maze             | 768 × 480   | 619,309                            | 68 %              | 2 of 2     |
| Slime mold | foraging-maze    | 768 × 480   | 618,788                            | 65 %              | 1 of 2     |
| Slime mold | snail-maze       | 768 × 768   | 878,214                            | 39 %              | 1 of 2     |
| Slime mold | corn-maze        | 960 × 640   | 912,156                            | 37 %              | 2 of 2     |
| Slime mold | shortest-path    | 768 × 768   | 990,211                            | 56 %              | 2 of 2     |
| Slime mold | steiner          | 768 × 768   | 990,270                            | 56 %              | 4 of 4     |
| Slime mold | shrinking        | 768 × 768   | 990,893                            | 56 %              | 19 of 19   |
| Slime mold | coarsening       | 800 × 800   | 1,074,344                          | 59 %              |            |
| Slime mold | voronoi          | 768 × 768   | 990,811                            | 46 %              | 72 of 72   |
| Slime mold | tokyo            | 1024 × 1024 | 1,761,577                          | 26 %              | 42 of 42   |
| Slime mold | tokyo-light      | 1024 × 1024 | 1,761,579                          | 23 %              | 42 of 42   |
| Slime mold | food-ring        | 768 × 768   | 988,708                            | 56 %              | 9 of 9     |
| Slime mold | rival-networks   | 768 × 768   | 495,325, 495,306                   | 68 %              | 10 of 10   |
| Slime mold | tokyo-rivals     | 880 × 880   | 650,479, 650,472                   | 27 %              | 42 of 42   |
| Slime mold | crown            | 1024 × 672  | 1,155,576                          | 68 %              | 1 of 1     |
| Slime mold | light            | 768 × 768   | 984,226                            | 55 %              | 6 of 6     |
| Slime mold | electrotaxis     | 768 × 736   | 948,076                            | 70 %              |            |
| Slime mold | y-maze           | 768 × 536   | 653,211                            | 22 %              | 2 of 2     |
| Slime mold | y-maze-both      | 768 × 536   | 600,013                            | 24 %              | 2 of 2     |
| Slime mold | y-maze-blank     | 768 × 536   | 690,437                            | 16 %              | 2 of 2     |
| Slime mold | slime-everywhere | 768 × 768   | 989,158                            | 59 %              | 1 of 1     |
| Slime mold | gate-or-and      | 880 × 344   | 252,507, 250,821                   | 20 %              | 2 of 2     |
| Slime mold | stair-light      | 768 × 288   | 179,953                            | 10 %              | 1 of 1     |
| Slime mold | two-of-three     | 768 × 400   | 160,717                            | 6 %               | 1 of 1     |
| Slime mold | one-plus-one     | 768 × 440   | 186,230                            | 6 %               | 1 of 1     |
| Slime mold | adds-0-to-3      | 1024 × 400  | 205,802                            | 5 %               | 1 of 1     |
| Slime mold | city-london      | 1024 × 1024 | 1,761,574                          | 55 %              | 67 of 67   |
| Slime mold | city-paris       | 1024 × 1024 | 1,761,583                          | 56 %              | 67 of 67   |
| Slime mold | city-berlin      | 1024 × 1024 | 1,761,582                          | 56 %              | 67 of 67   |
| Slime mold | city-madrid      | 1024 × 1024 | 1,761,580                          | 55 %              | 67 of 67   |
| Slime mold | city-rome        | 1024 × 1024 | 1,761,558                          | 47 %              | 67 of 67   |
| Slime mold | city-moscow      | 1024 × 1024 | 1,761,578                          | 55 %              | 67 of 67   |
| Slime mold | city-seoul       | 1024 × 1024 | 1,761,561                          | 54 %              | 55 of 55   |
| Slime mold | city-beijing     | 1024 × 1024 | 1,761,566                          | 56 %              | 67 of 67   |
| Slime mold | country-japan    | 1024 × 1024 | 1,759,922                          | 7 %               | 131 of 131 |
| Slime mold | country-germany  | 1024 × 1024 | 1,761,420                          | 33 %              | 151 of 151 |
| Slime mold | country-usa      | 1024 × 1024 | 1,760,402                          | 26 %              | 151 of 151 |
| Slime mold | network          | 768 × 768   | 988,452                            | 71 %              |            |
| Slime mold | hexagons         | 768 × 768   | 988,452                            | 71 %              |            |
| Slime mold | spots            | 768 × 768   | 988,452                            | 71 %              |            |
| Slime mold | stripes          | 768 × 768   | 988,452                            | 71 %              |            |
| Slime mold | wound            | 768 × 768   | 988,452                            | 71 %              |            |
| Slime mold | three-strains    | 768 × 480   | 205,937, 205,880, 205,808          | 100 %             |            |
| Slime mold | wide-weave       | 768 × 432   | 185,377, 185,345, 185,276          | 100 %             |            |
| Slime mold | two-strains      | 768 × 480   | 309,399, 309,476                   | 97 %              |            |
| Slime mold | closed-rim       | 1024 × 1024 | 1,758,112                          | 72 %              |            |
| Slime mold | siege            | 704 × 704   | 207,716, 207,688, 207,724, 207,710 | 70 %              |            |
| Slime mold | cyclones         | 768 × 480   | 309,530, 309,507                   | 98 %              |            |
| Slime mold | dunes            | 768 × 480   | 309,568, 309,561                   | 98 %              |            |
| Slime mold | dot-grid         | 768 × 480   | 205,787, 205,863, 206,165          | 99 %              |            |
| Jones      | three-networks   | 1024 × 1024 | 56,200                             | 21 %              | 12 of 12   |
| Jones      | two-networks     | 480 × 320   | 14,104                             | 34 %              | 9 of 9     |
| Jones      | living-dish      | 448 × 448   | 11,072                             | 21 %              | 9 of 9     |
| Jones      | maze             | 512 × 320   | 13,247                             | 17 %              | 2 of 2     |
| Jones      | foraging-maze    | 512 × 320   | 17,301                             | 39 %              | 2 of 2     |
| Jones      | snail-maze       | 384 × 384   | 12,034                             | 32 %              | 1 of 2     |
| Jones      | corn-maze        | 480 × 320   | 10,048                             | 24 %              | 2 of 2     |
| Jones      | tokyo            | 512 × 512   | 7,829                              | 12 %              | 42 of 42   |
| Jones      | tokyo-light      | 512 × 512   | 9,170                              | 13 %              | 42 of 42   |
| Jones      | food-ring        | 384 × 384   | 8,695                              | 23 %              | 9 of 9     |
| Jones      | rival-networks   | 384 × 384   | 8,658                              | 23 %              | 10 of 10   |
| Jones      | tokyo-rivals     | 512 × 512   | 7,829                              | 12 %              | 42 of 42   |
| Jones      | crown            | 520 × 340   | 14,411                             | 30 %              | 1 of 1     |
| Jones      | light            | 384 × 384   | 8,021                              | 21 %              | 6 of 6     |
| Jones      | y-maze           | 129 × 90    | 744                                | 24 %              | 2 of 2     |
| Jones      | y-maze-both      | 129 × 90    | 744                                | 24 %              | 2 of 2     |
| Jones      | y-maze-blank     | 129 × 90    | 744                                | 24 %              | 2 of 2     |
| Jones      | slime-everywhere | 169 × 169   | 1,580                              | 19 %              | 1 of 1     |
| Jones      | gate-or-and      | 576 × 224   | 2,287                              | 5 %               | 1 of 2     |
| Jones      | stair-light      | 270 × 100   | 3,177                              | 46 %              | 1 of 1     |
| Jones      | two-of-three     | 270 × 140   | 4,162                              | 41 %              | 1 of 1     |
| Jones      | one-plus-one     | 270 × 155   | 4,197                              | 39 %              | 1 of 1     |
| Jones      | adds-0-to-3      | 591 × 230   | 15,690                             | 44 %              | 1 of 1     |
| Jones      | city-london      | 1024 × 1024 | 61,967                             | 24 %              | 67 of 67   |
| Jones      | city-paris       | 1024 × 1024 | 59,717                             | 23 %              | 67 of 67   |
| Jones      | city-berlin      | 1024 × 1024 | 62,079                             | 24 %              | 67 of 67   |
| Jones      | city-madrid      | 1024 × 1024 | 61,127                             | 23 %              | 67 of 67   |
| Jones      | city-rome        | 1024 × 1024 | 47,441                             | 18 %              | 67 of 67   |
| Jones      | city-moscow      | 1024 × 1024 | 61,813                             | 23 %              | 67 of 67   |
| Jones      | city-seoul       | 1024 × 1024 | 57,676                             | 22 %              | 55 of 55   |
| Jones      | city-beijing     | 1024 × 1024 | 61,011                             | 23 %              | 67 of 67   |
| Jones      | country-japan    | 1024 × 1024 | 13,255                             | 5 %               | 131 of 131 |
| Jones      | country-germany  | 1024 × 1024 | 35,931                             | 14 %              | 151 of 151 |
| Jones      | country-usa      | 1024 × 1024 | 28,618                             | 11 %              | 151 of 151 |
| Jones      | three-strains    | 512 × 320   | 24,576                             | 29 %              |            |
| Jones      | wide-weave       | 512 × 288   | 22,118                             | 29 %              |            |
| Jones      | two-strains      | 512 × 320   | 24,576                             | 31 %              |            |
| Jones      | closed-rim       | 512 × 512   | 39,322                             | 32 %              |            |
| Jones      | siege            | 512 × 512   | 39,322                             | 26 %              |            |
| Jones      | cyclones         | 512 × 320   | 24,576                             | 31 %              |            |
| Jones      | dunes            | 512 × 320   | 24,576                             | 31 %              |            |
| Jones      | dot-grid         | 512 × 320   | 24,576                             | 31 %              |            |
| Extended   | living-dish      | 448 × 448   | 9,191                              | 22 %              | 9 of 9     |
| Extended   | shortest-path    | 200 × 200   | 800                                | 4 %               | 2 of 2     |
| Extended   | steiner          | 200 × 200   | 800                                | 5 %               | 4 of 4     |
| Extended   | shrinking        | 300 × 300   | 16,385                             | 24 %              | 19 of 19   |
| Extended   | coarsening       | 400 × 400   | 4,112                              | 9 %               |            |
| Extended   | voronoi          | 239 × 239   | 5,599                              | 24 %              | 72 of 72   |
| Extended   | electrotaxis     | 250 × 240   | 1,500                              | 7 %               |            |
| Extended   | network          | 200 × 200   | 6,000                              | 30 %              |            |
| Extended   | hexagons         | 200 × 200   | 6,000                              | 31 %              |            |
| Extended   | spots            | 200 × 200   | 8,000                              | 86 %              |            |
| Extended   | stripes          | 200 × 200   | 8,000                              | 100 %             |            |
| Extended   | wound            | 300 × 300   | 9,000                              | 85 %              |            |
