# Performance & Scalability
Measured isolated (shared VM 1.5 CPU, serial DB lock — NOT production capacity):
1,465 requests p50 284ms p95 1,711ms p99 2,800ms (v286 run); concurrency
/api/me 5/5,10/10,25/25,50/50,100/100. Bootstrap at 20,800 orders: 22MB, ~8s.
Maximum successfully tested: 100 concurrent synthetic users. 200/500 NOT TESTED.
Tested capacity != theoretical capacity.
